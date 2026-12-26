/* ============================================================
   EventEase Pro - login / register logic
   Public sign-up always creates a citizen (customer) account.
   The organiser logs in with the seeded admin account.
   ============================================================ */

document.addEventListener("DOMContentLoaded", () => {
  const alertEl = document.getElementById("authAlert");
  const tabLogin = document.getElementById("tabLogin");
  const tabRegister = document.getElementById("tabRegister");
  const loginForm = document.getElementById("loginForm");
  const registerForm = document.getElementById("registerForm");

  function showLogin() {
    tabLogin.classList.add("active"); tabRegister.classList.remove("active");
    loginForm.style.display = "block"; registerForm.style.display = "none";
    document.getElementById("authTitle").textContent = "Welcome back";
    document.getElementById("authSub").textContent = "Log in to book an event and chat with the organiser.";
    hideAlert(alertEl);
  }
  function showRegister() {
    tabRegister.classList.add("active"); tabLogin.classList.remove("active");
    registerForm.style.display = "block"; loginForm.style.display = "none";
    document.getElementById("authTitle").textContent = "Create your account";
    document.getElementById("authSub").textContent = "Register as a citizen to book events.";
    hideAlert(alertEl);
  }
  tabLogin.onclick = showLogin;
  tabRegister.onclick = showRegister;

  loginForm.onsubmit = async (e) => {
    e.preventDefault();
    hideAlert(alertEl);
    try {
      const data = await api("/api/login", {
        method: "POST",
        body: {
          email: document.getElementById("loginEmail").value.trim(),
          password: document.getElementById("loginPassword").value
        }
      });
      Auth.set(data.token, data.user);
      redirectAfterAuth();
    } catch (err) { showAlert(alertEl, err.message); }
  };

  registerForm.onsubmit = async (e) => {
    e.preventDefault();
    hideAlert(alertEl);
    try {
      const data = await api("/api/register", {
        method: "POST",
        body: {
          name: document.getElementById("regName").value.trim(),
          email: document.getElementById("regEmail").value.trim(),
          phone: document.getElementById("regPhone").value.trim(),
          password: document.getElementById("regPassword").value
        }
      });
      Auth.set(data.token, data.user);
      redirectAfterAuth();
    } catch (err) { showAlert(alertEl, err.message); }
  };
});

function redirectAfterAuth() {
  if (Auth.isAdmin()) location.href = "admin.html";
  else location.href = "booking.html";
}
