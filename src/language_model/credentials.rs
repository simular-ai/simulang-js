//! Bindings for the providers models send requests through, and the
//! credentials they send.

use std::collections::BTreeMap;
use std::sync::Arc;
use std::thread::ThreadId;

use napi::bindgen_prelude::{Function, FunctionRef};
use napi::{Env, Error, sys};
use napi_derive::napi;
use parking_lot::Mutex;

/// What a provider sends to say who the caller is: a bearer token, and the
/// headers that belong to it. The token is wiped from memory when the last
/// reference to the credentials is gone.
#[napi]
pub struct Credentials {
  pub(crate) inner: Arc<simulang_rs::Credentials>,
}

#[napi]
impl Credentials {
  #[napi(constructor, catch_unwind)]
  #[must_use]
  /// Credentials sent as `Authorization: Bearer <token>`. `expiresAtMs` is
  /// when the token expires, as a Unix timestamp in milliseconds, `null` if
  /// it does not expire. From then on it is not sent, and the
  /// invalid-credentials callback runs instead. `headers` go
  /// with every request that carries the token and win over headers of the
  /// same name in the provider file.
  pub fn new(token: String, expires_at_ms: Option<i64>, headers: BTreeMap<String, String>) -> Self {
    Self {
      inner: Arc::new(simulang_rs::Credentials::new(token, expires_at_ms, headers)),
    }
  }
}

/// A backend that models send requests through, loaded from a bundled
/// provider or a provider file. Every model of a provider sends the
/// credentials the provider holds, so they are set here once for all of them.
///
/// ```ts
/// const provider = Provider.byName('my-provider') // or model.provider
/// provider.setCredentials(new Credentials(await fetchToken(), null, {}))
/// ```
#[napi]
pub struct Provider {
  pub(crate) inner: Arc<simulang_rs::Provider>,
}

#[napi]
impl Provider {
  #[napi(factory, catch_unwind)]
  /// The provider loaded under `name`: a bundled provider (`"openrouter"`,
  /// `"simular_cloud"`, `"simular_hipaa"`) or the file name of a provider
  /// file without `.json`. Throws for a name that is not loaded.
  #[allow(clippy::needless_pass_by_value)]
  pub fn by_name(name: String) -> napi::Result<Self> {
    simulang_rs::Provider::by_name(&name)
      .map(|inner| Self { inner })
      .map_err(|e| Error::from_reason(e.to_string()))
  }

  #[napi(catch_unwind)]
  #[must_use]
  /// Every loaded provider, sorted by name.
  pub fn all() -> Vec<Provider> {
    simulang_rs::Provider::all()
      .into_iter()
      .map(|inner| Self { inner })
      .collect()
  }

  #[napi(getter, catch_unwind)]
  #[must_use]
  /// The name the provider was loaded under.
  pub fn name(&self) -> String {
    self.inner.name().to_string()
  }

  #[napi(catch_unwind)]
  /// Sets the credentials this provider sends from now on, for every model
  /// of it, also the ones made earlier.
  ///
  /// A provider whose file names an `auth_check_url` (the bundled
  /// `"openrouter"` does) is asked there first whether the credentials are
  /// valid. If it says no, this throws and the provider keeps the
  /// credentials it had. If it cannot be asked, the credentials are set and
  /// the first request tells.
  ///
  /// Without a call to this method a provider reads its environment
  /// variable (`<PROVIDER>_API_KEY`, e.g. `OPENROUTER_API_KEY`) and then its
  /// credentials file. Set credentials here when the application gets them
  /// some other way, or refreshes them while it runs.
  pub fn set_credentials(&self, credentials: &Credentials) -> napi::Result<()> {
    self
      .inner
      .set_credentials(Arc::clone(&credentials.inner))
      .map_err(|e| Error::from_reason(e.to_string()))
  }

  #[napi(catch_unwind)]
  /// Asks this provider's auth-check endpoint whether the credentials it
  /// holds are still valid, and throws if they are not. Credentials are
  /// checked when they are set, so this finds what changed since, e.g. a key
  /// revoked before a long run.
  ///
  /// ```ts
  /// GroundingModel.default().provider.checkCredentials()
  /// ```
  pub fn check_credentials(&self) -> napi::Result<()> {
    self
      .inner
      .check_credentials()
      .map_err(|e| Error::from_reason(e.to_string()))
  }

  #[napi(catch_unwind)]
  /// Sets the function that runs when this provider's credentials are
  /// missing, expired, or answered with HTTP 401. It gets the provider and
  /// calls `setCredentials` on it when it has new ones; the request is then
  /// sent again, once. Rejected credentials are removed before it runs, so
  /// they are never sent again. If it sets none, or the same token again,
  /// the model call throws a credentials error.
  ///
  /// `null` brings back the default, which reads the provider's environment
  /// variable and then its credentials file.
  ///
  /// The function runs inside the model call that needs the credentials, so
  /// it has to finish synchronously: a Promise it returns is not awaited. An
  /// application whose refresh is asynchronous calls `setCredentials` ahead
  /// of time instead.
  ///
  /// The model call throws a credentials error that says why when the
  /// function throws, when the request is made on another thread than the one
  /// that set the function, or when the JavaScript environment that set it
  /// has ended (a worker that exited, a page that was reloaded): set it again
  /// from the new one. The function must not call a model of this provider:
  /// that call would wait for the function to end, and never return.
  ///
  /// ```ts
  /// provider.onInvalidCredentials((provider) => {
  ///   provider.setCredentials(new Credentials(readTokenFromKeychainSync(), null, {}))
  /// })
  /// ```
  pub fn on_invalid_credentials(
    &self,
    env: Env,
    #[napi(ts_arg_type = "((provider: Provider) => void) | null")] callback: Option<
      Function<'_, Provider, ()>,
    >,
  ) -> napi::Result<()> {
    let Some(callback) = callback else {
      self.inner.on_invalid_credentials(None);
      return Ok(());
    };
    let callback = Arc::new(JsCallback {
      function: Mutex::new(Some(callback.create_ref()?)),
      thread: std::thread::current().id(),
      env: env.raw(),
    });
    // Weak: a replaced callback releases the function without waiting for the
    // environment to end.
    env.add_env_cleanup_hook(Arc::downgrade(&callback), |callback| {
      if let Some(callback) = callback.upgrade() {
        callback.function.lock().take();
      }
    })?;
    // Weak: the provider holds this callback, so a strong reference would
    // keep the provider alive through itself.
    let provider = Arc::downgrade(&self.inner);
    self.inner.on_invalid_credentials(Some(Box::new(move |_| {
      let inner = provider.upgrade().ok_or("the provider is gone")?;
      callback.call(Provider { inner })
    })));
    Ok(())
  }
}

/// A JavaScript function that Rust calls. It can only run on the thread
/// that gave it, and only while its environment lives.
struct JsCallback {
  /// Emptied when the environment ends.
  function: Mutex<Option<FunctionRef<Provider, ()>>>,
  thread: ThreadId,
  env: sys::napi_env,
}

// SAFETY: `env` is read only after checking the current thread is `thread`.
unsafe impl Send for JsCallback {}
// SAFETY: as above.
unsafe impl Sync for JsCallback {}

impl JsCallback {
  /// Calls the function. The error says why it could not run, or what it
  /// threw.
  fn call(&self, provider: Provider) -> Result<(), String> {
    let function = self.function.lock();
    let function = function.as_ref().ok_or(
      "the JavaScript environment that set it has ended; set it again with        onInvalidCredentials",
    )?;
    if std::thread::current().id() != self.thread {
      return Err(
        "it was set on another thread and can only run there; call setCredentials before          the request, or set a callback on this thread"
          .to_string(),
      );
    }
    function
      .borrow_back(&Env::from_raw(self.env))
      .and_then(|function| function.call(provider))
      .map_err(|e| format!("it threw: {}", e.reason))
  }
}
