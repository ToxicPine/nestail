const route = location.pathname.split("/")[1];
const fragment = location.hash.slice(1);
const slash = fragment.indexOf("/");
const grant = slash === -1 ? fragment : fragment.slice(0, slash);
const targetPath = slash === -1 ? "/" : fragment.slice(slash);

history.replaceState(history.state, "", location.pathname + location.search);

if (!grant) {
  renderError("Authentication required.");
} else {
  try {
    const response = await fetch("/__auth/consume", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ route, grant })
    });

    if (response.ok) {
      location.replace("/" + route + targetPath.replace(/%23/i, "#"));
    } else {
      const error = await response.json();
      renderError(error.message || "Authentication failed.");
    }
  } catch {
    renderError("Authentication failed.");
  }
}

function renderError(message: string) {
  document.body.textContent = "";
  const heading = document.createElement("h1");
  heading.textContent = message;
  document.body.appendChild(heading);
}
