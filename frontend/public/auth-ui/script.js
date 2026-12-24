const signinCard = document.querySelector("#signin-card");
const signupCard = document.querySelector("#signup-card");
const backgroundVideo = document.querySelector("[data-background-video]");
const backgroundSource = backgroundVideo?.querySelector("source");
const backgroundVideoOptions = {
  original: "/bizagent-background.mp4",
  alternate: "/bizagent-background-alternate.mp4",
};
const savedBackgroundVideo = window.localStorage.getItem("bizagent-background-video");
if (backgroundSource) {
  const selectedVideo = Object.prototype.hasOwnProperty.call(backgroundVideoOptions, savedBackgroundVideo)
    ? backgroundVideoOptions[savedBackgroundVideo]
    : backgroundVideoOptions.original;
  backgroundSource.src = selectedVideo;
  backgroundVideo.load();
}
const staticMotionQuery = window.matchMedia(
  "(prefers-reduced-motion: reduce), (max-width: 640px), (pointer: coarse), (hover: none)"
);
const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
const lowCoreCount = navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= 4;
const lowMemory = typeof navigator.deviceMemory === "number" && navigator.deviceMemory <= 4;
if (backgroundVideo) {
  const backgroundScene = backgroundVideo.closest(".ambient-scene");
  const syncVideoPlayback = () => {
    backgroundScene.dataset.hidden = String(document.hidden);
    const staticMotion = staticMotionQuery.matches || lowCoreCount || lowMemory;
    backgroundScene.dataset.static = String(staticMotion);
    if (document.hidden || reducedMotionQuery.matches) {
      backgroundVideo.pause();
      return;
    }
    backgroundVideo.play().catch((error) => {
      if (error.name === "AbortError") return;
      console.warn("Background video playback could not start.", error);
      backgroundScene.dataset.static = "true";
    });
  };
  syncVideoPlayback();
  document.addEventListener("visibilitychange", syncVideoPlayback);
  staticMotionQuery.addEventListener("change", syncVideoPlayback);
  reducedMotionQuery.addEventListener("change", syncVideoPlayback);
}
const authSurface = document.querySelector(".auth-card-surface");
const authMotionQuery = window.matchMedia(
  "(hover: hover) and (pointer: fine) and (min-width: 641px) and (prefers-reduced-motion: no-preference)"
);
if (authSurface) {
  const current = { rx: 0, ry: 0, x: 50, y: 50 };
  const target = { ...current };
  let frameId = 0;

  const writeCurrent = () => {
    authSurface.style.setProperty("--rx", `${current.rx.toFixed(3)}deg`);
    authSurface.style.setProperty("--ry", `${current.ry.toFixed(3)}deg`);
    authSurface.style.setProperty("--glass-pointer-x", `${current.x.toFixed(1)}%`);
    authSurface.style.setProperty("--glass-pointer-y", `${current.y.toFixed(1)}%`);
  };
  const animate = () => {
    frameId = 0;
    if (document.hidden) return;
    const damping = 0.16;
    current.rx += (target.rx - current.rx) * damping;
    current.ry += (target.ry - current.ry) * damping;
    current.x += (target.x - current.x) * damping;
    current.y += (target.y - current.y) * damping;
    writeCurrent();
    const unsettled = Math.abs(target.rx - current.rx) > 0.01
      || Math.abs(target.ry - current.ry) > 0.01
      || Math.abs(target.x - current.x) > 0.1
      || Math.abs(target.y - current.y) > 0.1;
    if (unsettled) {
      frameId = window.requestAnimationFrame(animate);
    } else if (target.rx === 0 && target.ry === 0 && target.x === 50 && target.y === 50) {
      authSurface.removeAttribute("data-glass-active");
    }
  };
  const requestFrame = () => {
    if (!document.hidden && !frameId) frameId = window.requestAnimationFrame(animate);
  };
  const resetTarget = () => {
    target.rx = 0;
    target.ry = 0;
    target.x = 50;
    target.y = 50;
    requestFrame();
  };
  const handlePointerMove = (event) => {
    if (!authMotionQuery.matches || event.pointerType !== "mouse") return;
    const bounds = authSurface.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const x = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
    const y = Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height));
    target.rx = (0.5 - y) * 5;
    target.ry = (x - 0.5) * 5;
    target.x = x * 100;
    target.y = y * 100;
    authSurface.setAttribute("data-glass-active", "true");
    requestFrame();
  };
  const handleMotionChange = () => {
    if (authMotionQuery.matches) return;
    if (frameId) window.cancelAnimationFrame(frameId);
    frameId = 0;
    current.rx = 0;
    current.ry = 0;
    current.x = 50;
    current.y = 50;
    resetTarget();
    writeCurrent();
    authSurface.removeAttribute("data-glass-active");
  };
  const handleVisibilityChange = () => {
    authSurface.dataset.glassPaused = String(document.hidden);
    if (!document.hidden) return;
    if (frameId) window.cancelAnimationFrame(frameId);
    frameId = 0;
    current.rx = 0;
    current.ry = 0;
    current.x = 50;
    current.y = 50;
    resetTarget();
    writeCurrent();
    authSurface.removeAttribute("data-glass-active");
  };
  authSurface.addEventListener("pointermove", handlePointerMove, { passive: true });
  authSurface.addEventListener("pointerleave", resetTarget);
  authMotionQuery.addEventListener("change", handleMotionChange);
  document.addEventListener("visibilitychange", handleVisibilityChange);
}
const query = new URLSearchParams(window.location.search);
const configuredApiBase =
  window.BIZAGENT_API_URL ||
  window.localStorage.getItem("bizagent-api-url") ||
  `${window.location.protocol}//${window.location.hostname}:8000`;
const apiUrl = new URL(configuredApiBase, window.location.href);
const loopbackHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
if (loopbackHosts.has(window.location.hostname) && loopbackHosts.has(apiUrl.hostname)) {
  apiUrl.hostname = window.location.hostname;
}
const API_BASE = apiUrl.toString().replace(/\/+$/, "");
const formState = new Map([
  ["signin-form", { challengeId: "", email: "", purpose: "signin", name: "" }],
  ["signup-form", { challengeId: "", email: "", purpose: "signup", name: "" }],
]);
const resendTimers = new Map();

function showFeedback(formName, message, isError = false, status = 0) {
  const feedback = document.querySelector(`#${formName}-feedback`);
  feedback.querySelector("[data-feedback-message]").textContent = message;
  feedback.classList.toggle("is-error", isError);
  feedback.classList.toggle("is-warning", isError && status === 429);
  feedback.hidden = false;
}

function clearFeedback(formName) {
  const feedback = document.querySelector(`#${formName}-feedback`);
  feedback.querySelector("[data-feedback-message]").textContent = "";
  feedback.classList.remove("is-error");
  feedback.classList.remove("is-warning");
  feedback.hidden = true;
}

function switchForm(mode) {
  const isSignup = mode === "signup";
  signinCard.classList.toggle("is-active", !isSignup);
  signupCard.classList.toggle("is-active", isSignup);
  signinCard.setAttribute("aria-hidden", String(isSignup));
  signupCard.setAttribute("aria-hidden", String(!isSignup));
  signinCard.inert = isSignup;
  signupCard.inert = !isSignup;
  document.querySelectorAll("[data-auth-toggle]").forEach((button) => {
    const selected = button.dataset.authToggle === mode;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  clearFeedback("signin");
  clearFeedback("signup");
  document.title = isSignup ? "Create your BizAgent account" : "Sign in to BizAgent";
  const heading = document.querySelector(isSignup ? "#signup-title" : "#signin-title");
  heading.setAttribute("tabindex", "-1");
  heading.focus({ preventScroll: true });
}

document.querySelectorAll("[data-switch]").forEach((button) => {
  button.addEventListener("click", () => switchForm(button.dataset.switch));
});

if (query.get("mode") === "signup") {
  switchForm("signup");
}

function setFieldError(input, message) {
  input.setAttribute("aria-invalid", "true");
  input.closest(".input-shell")?.setAttribute("aria-invalid", "true");
  const error = document.getElementById(input.getAttribute("aria-describedby"));
  if (error) error.textContent = message;
}

function clearFieldError(input) {
  input.removeAttribute("aria-invalid");
  input.closest(".input-shell")?.removeAttribute("aria-invalid");
  const error = document.getElementById(input.getAttribute("aria-describedby"));
  if (error) error.textContent = "";
}

async function postAuth(path, payload) {
  const response = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error("The authentication server returned an invalid response.");
  }
  if (!response.ok) {
    const error = new Error(data.detail || "Authentication request failed.");
    error.status = response.status;
    error.retryAfter = Number(response.headers.get("Retry-After")) || 0;
    throw error;
  }
  return data;
}

function setFormStep(form, showEmail) {
  const emailStep = form.querySelector("[data-email-step]");
  const otpStep = form.querySelector("[data-otp-step]");
  emailStep.hidden = !showEmail;
  otpStep.hidden = showEmail;
  if (showEmail) {
    emailStep.querySelector('input[type="email"]').focus({ preventScroll: true });
  } else {
    otpStep.querySelector('input[name="code"]').focus({ preventScroll: true });
  }
}

function startResendCountdown(form, seconds) {
  const formId = form.id;
  const oldTimer = resendTimers.get(formId);
  if (oldTimer) window.clearInterval(oldTimer);

  const button = form.querySelector("[data-resend]");
  const label = button.querySelector("[data-resend-label]");
  let remaining = Math.max(0, Math.ceil(seconds));
  const updateLabel = () => {
    button.disabled = remaining > 0;
    label.textContent = remaining > 0 ? `Resend code in ${remaining}s` : "Resend code";
  };
  updateLabel();
  if (remaining === 0) {
    resendTimers.delete(formId);
    return;
  }
  const timer = window.setInterval(() => {
    remaining -= 1;
    updateLabel();
    if (remaining <= 0) {
      window.clearInterval(timer);
      resendTimers.delete(formId);
    }
  }, 1000);
  resendTimers.set(formId, timer);
}

function validateEmailField(input) {
  input.value = input.value.trim();
  clearFieldError(input);
  if (!input.value || !input.validity.valid) {
    setFieldError(input, "Enter a valid email address.");
    input.focus();
    return false;
  }
  input.value = input.value.toLowerCase();
  return true;
}

async function requestCode(form) {
  const state = formState.get(form.id);
  const emailStep = form.querySelector("[data-email-step]");
  const emailInput = emailStep.querySelector('input[type="email"]');
  if (!validateEmailField(emailInput)) return;

  const nameInput = emailStep.querySelector('input[name="name"]');
  const name = nameInput ? nameInput.value.trim() : "";
  if (nameInput && name.length > 120) {
    setFieldError(nameInput, "Name must be 120 characters or fewer.");
    nameInput.focus();
    return;
  }
  const passwordInput = emailStep.querySelector('input[name="password"]');
  if (state.purpose === "signup" && passwordInput) {
    clearFieldError(passwordInput);
    if (passwordInput.value.length < 12) {
      setFieldError(passwordInput, "Password must be at least 12 characters.");
      passwordInput.focus();
      return;
    }
  }
  const button = form.id === "signin-form"
    ? form.querySelector("[data-sign-in-with-code]")
    : emailStep.querySelector('button[type="submit"]');
  const label = button.querySelector("[data-submit-label]") || button;
  const idleLabel = label.textContent;
  button.disabled = true;
  button.classList.add("is-loading");
  label.textContent = "Sending code…";
  clearFeedback(form.id.replace("-form", ""));
  try {
    const payload = { email: emailInput.value, purpose: state.purpose };
    if (state.purpose === "signup" && name) payload.name = name;
    const result = await postAuth("/api/auth/otp/request", payload);
    state.challengeId = result.challenge_id;
    state.email = result.email;
    state.name = name;
    form.querySelector("[data-otp-prompt]").textContent = `Enter the code sent to ${state.email}.`;
    form.querySelector('input[name="code"]').value = "";
    setFormStep(form, false);
    startResendCountdown(form, result.resend_after_seconds || 60);
  } catch (error) {
    showFeedback(form.id.replace("-form", ""), error.message, true, error.status);
  } finally {
    button.disabled = false;
    button.classList.remove("is-loading");
    label.textContent = idleLabel;
  }
}

async function signInWithPassword(form) {
  const emailInput = form.querySelector('input[name="email"]');
  const passwordInput = form.querySelector('input[name="password"]');
  if (!validateEmailField(emailInput)) return;
  clearFieldError(passwordInput);
  if (passwordInput.value.length < 12) {
    setFieldError(passwordInput, "Enter a password with at least 12 characters.");
    passwordInput.focus();
    return;
  }

  const button = form.querySelector("[data-password-signin]");
  const label = button.querySelector("[data-submit-label]");
  button.disabled = true;
  button.classList.add("is-loading");
  label.textContent = "Signing in…";
  clearFeedback("signin");
  try {
    await postAuth("/api/auth/password/signin", {
      email: emailInput.value,
      password: passwordInput.value,
    });
    window.location.replace("/");
  } catch (error) {
    showFeedback("signin", error.message, true, error.status);
  } finally {
    button.disabled = false;
    button.classList.remove("is-loading");
    label.textContent = "Sign in with password";
  }
}

async function verifyCode(form) {
  const state = formState.get(form.id);
  const codeInput = form.querySelector('input[name="code"]');
  const code = codeInput.value.trim();
  clearFieldError(codeInput);
  if (!/^\d{6}$/.test(code)) {
    setFieldError(codeInput, "Enter the 6-digit code from your email.");
    codeInput.focus();
    return;
  }
  const button = form.querySelector('[data-otp-step] button[type="submit"]');
  const label = button.querySelector("[data-submit-label]");
  button.disabled = true;
  button.classList.add("is-loading");
  label.textContent = "Verifying…";
  clearFeedback(form.id.replace("-form", ""));
  try {
    const payload = {
      challenge_id: state.challengeId,
      email: state.email,
      code,
    };
    const passwordInput = form.querySelector('input[name="password"]');
    if (form.id === "signup-form" && passwordInput) payload.password = passwordInput.value;
    await postAuth("/api/auth/otp/verify", payload);
    window.location.replace("/");
  } catch (error) {
    if (error.status === 400) {
      setFieldError(codeInput, error.message);
      codeInput.value = "";
      codeInput.focus();
    } else {
      showFeedback(form.id.replace("-form", ""), error.message, true, error.status);
      if (error.status === 410) {
        codeInput.value = "";
        codeInput.focus();
      }
    }
  } finally {
    button.disabled = false;
    button.classList.remove("is-loading");
    label.textContent = state.purpose === "signup" ? "Verify and create account" : "Verify and sign in";
  }
}

async function resendCode(form) {
  const state = formState.get(form.id);
  if (!state.challengeId) return;
  const button = form.querySelector("[data-resend]");
  button.disabled = true;
  clearFeedback(form.id.replace("-form", ""));
  try {
    const result = await postAuth("/api/auth/otp/resend", {
      challenge_id: state.challengeId,
      email: state.email,
    });
    showFeedback(form.id.replace("-form", ""), `A new code was sent to ${state.email}.`);
    form.querySelector('input[name="code"]').value = "";
    clearFieldError(form.querySelector('input[name="code"]'));
    startResendCountdown(form, result.resend_after_seconds || 60);
  } catch (error) {
    showFeedback(form.id.replace("-form", ""), error.message, true, error.status);
    if (error.retryAfter) startResendCountdown(form, error.retryAfter);
    else button.disabled = false;
  }
}

document.querySelectorAll("form[id$='-form']").forEach((form) => {
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (form.id === "signin-form" && !form.querySelector("[data-email-step]").hidden) {
      signInWithPassword(form);
    } else if (form.querySelector("[data-email-step]").hidden) {
      verifyCode(form);
    } else {
      requestCode(form);
    }
  });

  form.querySelector("[data-sign-in-with-code]")?.addEventListener("click", () => requestCode(form));

  form.addEventListener("input", (event) => {
    if (!(event.target instanceof HTMLInputElement)) return;
    clearFieldError(event.target);
    clearFeedback(form.id.replace("-form", ""));
    if (event.target.id === "signup-password") updatePasswordMeter(event.target);
    if (event.target.name === "code") {
      event.target.value = event.target.value.replace(/\D/g, "").slice(0, 6);
    }
  });

  const codeInput = form.querySelector('input[name="code"]');
  codeInput.addEventListener("paste", (event) => {
    const pasted = event.clipboardData?.getData("text") || "";
    const digits = pasted.replace(/\D/g, "").slice(0, 6);
    if (!digits) return;
    event.preventDefault();
    codeInput.value = digits;
    codeInput.dispatchEvent(new Event("input", { bubbles: true }));
  });

  form.querySelector("[data-resend]").addEventListener("click", () => resendCode(form));
  form.querySelector("[data-change-email]").addEventListener("click", () => {
    const state = formState.get(form.id);
    state.challengeId = "";
    form.querySelector('input[name="code"]').value = "";
    clearFieldError(form.querySelector('input[name="code"]'));
    clearFeedback(form.id.replace("-form", ""));
    setFormStep(form, true);
  });
});

function updatePasswordMeter(input) {
  const meter = document.querySelector("[data-password-meter]");
  const fill = meter.querySelector("[data-password-meter-fill]");
  const label = meter.querySelector("[data-password-meter-label]");
  const length = input.value.length;

  if (!length) {
    meter.dataset.level = "0";
    fill.style.width = "0%";
    label.textContent = "At least 12 characters";
  } else if (length < 12) {
    meter.dataset.level = "1";
    fill.style.width = `${Math.min(100, (length / 12) * 100)}%`;
    label.textContent = `${length}/12 characters`;
  } else if (length < 16) {
    meter.dataset.level = "2";
    fill.style.width = "76%";
    label.textContent = "Meets the 12-character minimum";
  } else {
    meter.dataset.level = "3";
    fill.style.width = "100%";
    label.textContent = "Good password length";
  }
}

document.querySelectorAll("[data-toggle-password]").forEach((button) => {
  const input = document.getElementById(button.getAttribute("aria-controls"));
  button.addEventListener("click", () => {
    const showPassword = input.type === "password";
    input.type = showPassword ? "text" : "password";
    button.setAttribute("aria-pressed", String(showPassword));
    button.setAttribute("aria-label", showPassword ? "Hide password" : "Show password");
  });
});

updatePasswordMeter(document.querySelector("#signup-password"));
