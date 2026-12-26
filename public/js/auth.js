/* ============================================================
   EventEase Pro - OTP-verified login, registration & Google Sign-In
   ============================================================ */

let loginChallenge = { challengeId: "", email: "" };
let regChallenge = { challengeId: "", email: "" };

document.addEventListener("DOMContentLoaded", async () => {
  await Auth.init();
  if (Auth.isLoggedIn()) {
    redirectAfterAuth();
    return;
  }

  const alertEl = document.getElementById("authAlert");
  const tabLogin = document.getElementById("tabLogin");
  const tabRegister = document.getElementById("tabRegister");
  const loginForm = document.getElementById("loginForm");
  const loginOtpForm = document.getElementById("loginOtpForm");
  const registerForm = document.getElementById("registerForm");
  const registerOtpForm = document.getElementById("registerOtpForm");

  function showLogin() {
    tabLogin.classList.add("active");
    tabRegister.classList.remove("active");
    loginForm.style.display = "block";
    loginOtpForm.style.display = "none";
    registerForm.style.display = "none";
    registerOtpForm.style.display = "none";
    document.getElementById("authTitle").textContent = "Welcome back";
    document.getElementById("authSub").textContent = "Log in with email & OTP verification, or continue with Google.";
    hideAlert(alertEl);
  }

  function showRegister() {
    tabRegister.classList.add("active");
    tabLogin.classList.remove("active");
    loginForm.style.display = "none";
    loginOtpForm.style.display = "none";
    registerForm.style.display = "block";
    registerOtpForm.style.display = "none";
    document.getElementById("authTitle").textContent = "Create your account";
    document.getElementById("authSub").textContent = "Verify your email with a 6-digit OTP to start booking.";
    hideAlert(alertEl);
  }

  tabLogin.onclick = showLogin;
  tabRegister.onclick = showRegister;

  async function requestLoginOtp() {
    hideAlert(alertEl);
    const email = document.getElementById("loginEmail").value.trim().toLowerCase();
    const password = document.getElementById("loginPassword").value;
    const btn = document.getElementById("loginSendOtpBtn");
    btn.disabled = true;
    btn.textContent = "Sending OTP...";
    try {
      const data = await api("/api/auth/login/send-otp", {
        method: "POST",
        body: { email, password }
      });
      loginChallenge = { challengeId: data.challengeId, email };
      document.getElementById("loginOtpMsg").textContent = data.message || `OTP sent to ${email}.`;
      const prevEl = document.getElementById("loginOtpPreview");
      if (data.previewOtp) {
        prevEl.style.display = "block";
        prevEl.innerHTML = `Verification code (SMTP not configured):<strong>${esc(data.previewOtp)}</strong>`;
      } else {
        prevEl.style.display = "none";
        prevEl.textContent = "";
      }
      document.getElementById("loginOtpInput").value = "";
      loginForm.style.display = "none";
      loginOtpForm.style.display = "block";
      document.getElementById("loginOtpInput").focus();
    } catch (err) {
      showAlert(alertEl, err.message);
    } finally {
      btn.disabled = false;
      btn.innerHTML = "Send Login OTP &rarr;";
    }
  }

  loginForm.onsubmit = (e) => { e.preventDefault(); requestLoginOtp(); };
  document.getElementById("loginResendBtn").onclick = requestLoginOtp;
  document.getElementById("loginBackBtn").onclick = showLogin;

  loginOtpForm.onsubmit = async (e) => {
    e.preventDefault();
    hideAlert(alertEl);
    const otp = document.getElementById("loginOtpInput").value.trim();
    const btn = document.getElementById("loginVerifyOtpBtn");
    btn.disabled = true;
    btn.textContent = "Verifying...";
    try {
      const data = await api("/api/auth/login/verify-otp", {
        method: "POST",
        body: { email: loginChallenge.email, challengeId: loginChallenge.challengeId, otp }
      });
      Auth.setUser(data.user);
      redirectAfterAuth();
    } catch (err) {
      showAlert(alertEl, err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = "Verify OTP & Login";
    }
  };

  async function requestRegisterOtp() {
    hideAlert(alertEl);
    const name = document.getElementById("regName").value.trim();
    const email = document.getElementById("regEmail").value.trim().toLowerCase();
    const phone = document.getElementById("regPhone").value.trim();
    const password = document.getElementById("regPassword").value;
    const btn = document.getElementById("regSendOtpBtn");
    btn.disabled = true;
    btn.textContent = "Sending OTP...";
    try {
      const data = await api("/api/auth/register/send-otp", {
        method: "POST",
        body: { name, email, phone, password }
      });
      regChallenge = { challengeId: data.challengeId, email };
      document.getElementById("regOtpMsg").textContent = data.message || `OTP sent to ${email}.`;
      const prevEl = document.getElementById("regOtpPreview");
      if (data.previewOtp) {
        prevEl.style.display = "block";
        prevEl.innerHTML = `Verification code (SMTP not configured):<strong>${esc(data.previewOtp)}</strong>`;
      } else {
        prevEl.style.display = "none";
        prevEl.textContent = "";
      }
      document.getElementById("regOtpInput").value = "";
      registerForm.style.display = "none";
      registerOtpForm.style.display = "block";
      document.getElementById("regOtpInput").focus();
    } catch (err) {
      showAlert(alertEl, err.message);
    } finally {
      btn.disabled = false;
      btn.innerHTML = "Send Verification OTP &rarr;";
    }
  }

  registerForm.onsubmit = (e) => { e.preventDefault(); requestRegisterOtp(); };
  document.getElementById("regResendBtn").onclick = requestRegisterOtp;
  document.getElementById("regBackBtn").onclick = showRegister;

  registerOtpForm.onsubmit = async (e) => {
    e.preventDefault();
    hideAlert(alertEl);
    const otp = document.getElementById("regOtpInput").value.trim();
    const btn = document.getElementById("regVerifyOtpBtn");
    btn.disabled = true;
    btn.textContent = "Creating account...";
    try {
      const data = await api("/api/auth/register/verify-otp", {
        method: "POST",
        body: { email: regChallenge.email, challengeId: regChallenge.challengeId, otp }
      });
      Auth.setUser(data.user);
      redirectAfterAuth();
    } catch (err) {
      showAlert(alertEl, err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = "Verify OTP & Create Account";
    }
  };

  document.getElementById("googleSignInBtn").onclick = async () => {
    hideAlert(alertEl);
    const btn = document.getElementById("googleSignInBtn");
    btn.disabled = true;
    try {
      if (!window.EventEaseFirebase) {
        throw new Error("Google sign-in is still loading. Please try again in a second.");
      }
      const { idToken } = await window.EventEaseFirebase.signInWithGoogle();
      const data = await api("/api/auth/firebase", {
        method: "POST",
        body: { idToken }
      });
      Auth.setUser(data.user);
      redirectAfterAuth();
    } catch (err) {
      showAlert(alertEl, err.message || "Google sign-in failed.");
    } finally {
      btn.disabled = false;
    }
  };
});

function redirectAfterAuth() {
  if (Auth.isAdmin()) location.href = "admin.html";
  else location.href = "booking.html";
}
