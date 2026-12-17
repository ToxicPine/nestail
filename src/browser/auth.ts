const route = location.pathname.split("/")[1];
const fragment = location.hash.slice(1);
const pathStart = fragment.indexOf("/");
const grant = pathStart === -1 ? fragment : fragment.slice(0, pathStart);
const targetPath = pathStart === -1 ? "/" : fragment.slice(pathStart);

const authenticated = document.documentElement.dataset.authenticated === "true";
const isGrant = /^eyJ[A-Za-z0-9_-]+[.][A-Za-z0-9_-]+[.][A-Za-z0-9_-]+$/.test(
  grant,
);

if (authenticated && !isGrant) {
  location.replace("/" + route + "/" + location.search + location.hash);
} else if (!grant) {
  showAuthError("Authentication required.");
} else {
  history.replaceState(history.state, "", location.pathname + location.search);
  try {
    const response = await fetch("/__auth/consume", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ route, grant }),
    });

    if (response.ok) {
      location.replace("/" + route + targetPath.replace(/%23/i, "#"));
    } else {
      const error = await response.json();
      showAuthError(error.message || "Authentication failed.");
    }
  } catch {
    showAuthError("Authentication failed.");
  }
}

function showAuthError(message: string) {
  document.body.textContent = "";
  const heading = document.createElement("h1");
  heading.textContent = message;
  document.body.appendChild(heading);
}
