const flipper = document.querySelector("#auth-flipper");
const signinCard = document.querySelector("#signin-card");
const signupCard = document.querySelector("#signup-card");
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

function showFeedback(formName, message, isError = false) {
  const feedback = document.querySelector(`#${formName}-feedback`);
  feedback.textContent = message;
  feedback.classList.toggle("is-error", isError);
  feedback.hidden = false;
}

function clearFeedback(formName) {
  const feedback = document.querySelector(`#${formName}-feedback`);
  feedback.textContent = "";
  feedback.classList.remove("is-error");
  feedback.hidden = true;
}

function switchForm(mode) {
  const isSignup = mode === "signup";
  flipper.classList.toggle("is-signup", isSignup);
  signinCard.classList.toggle("is-active", !isSignup);
  signupCard.classList.toggle("is-active", isSignup);
  signinCard.setAttribute("aria-hidden", String(isSignup));
  signupCard.setAttribute("aria-hidden", String(!isSignup));
  signinCard.inert = isSignup;
  signupCard.inert = !isSignup;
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
    showFeedback(form.id.replace("-form", ""), error.message, true);
  } finally {
    button.disabled = false;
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
  label.textContent = "Signing in…";
  clearFeedback("signin");
  try {
    await postAuth("/api/auth/password/signin", {
      email: emailInput.value,
      password: passwordInput.value,
    });
    window.location.replace("/");
  } catch (error) {
    showFeedback("signin", error.message, true);
  } finally {
    button.disabled = false;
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
      showFeedback(form.id.replace("-form", ""), error.message, true);
      if (error.status === 410) {
        codeInput.value = "";
        codeInput.focus();
      }
    }
  } finally {
    button.disabled = false;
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
    showFeedback(form.id.replace("-form", ""), error.message, true);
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

function resetTilt(surface) {
  surface.style.setProperty("--tilt-x", "0deg");
  surface.style.setProperty("--tilt-y", "0deg");
  surface.style.setProperty("--light-x", "50%");
  surface.style.setProperty("--light-y", "0%");
}

function handleTilt(event) {
  const surface = event.currentTarget;
  const card = surface.closest(".auth-card");
  const motionDisabled = window.matchMedia("(prefers-reduced-motion: reduce), (pointer: coarse), (hover: none)").matches;
  if (!card.classList.contains("is-active") || surface.classList.contains("is-interacting") || event.target.closest("form,button,a,label") || event.pointerType === "touch" || motionDisabled) return;

  const bounds = surface.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const x = (event.clientX - bounds.left) / bounds.width;
  const y = (event.clientY - bounds.top) / bounds.height;
  const rotateY = (x - 0.5) * 6;
  const rotateX = (0.5 - y) * 6;
  surface.style.setProperty("--tilt-x", `${rotateX.toFixed(2)}deg`);
  surface.style.setProperty("--tilt-y", `${rotateY.toFixed(2)}deg`);
  surface.style.setProperty("--light-x", `${(x * 100).toFixed(1)}%`);
  surface.style.setProperty("--light-y", `${(y * 100).toFixed(1)}%`);
}

document.querySelectorAll("[data-tilt-surface]").forEach((surface) => {
  surface.addEventListener("pointermove", handleTilt);
  surface.addEventListener("pointerleave", () => resetTilt(surface));
  surface.addEventListener("pointerover", (event) => {
    if (!event.target.closest("form,button,a,label")) return;
    surface.classList.add("is-interacting");
    resetTilt(surface);
  });
  surface.addEventListener("pointerout", (event) => {
    if (!event.target.closest("form,button,a,label")) return;
    const nextTarget = event.relatedTarget;
    if (!(nextTarget instanceof Element) || !nextTarget.closest("form,button,a,label")) {
      surface.classList.remove("is-interacting");
    }
  });
});
