// A new grant for this port changes only the fragment, so the page won't rerun.
window.addEventListener("hashchange", () => location.reload());

const route = location.pathname.slice(1);
const fragment = location.hash.slice(1);
const pathStart = fragment.indexOf("/");
const grant = pathStart === -1 ? fragment : fragment.slice(0, pathStart);
const targetPath =
  pathStart === -1
    ? "/" + location.search
    : fragment.slice(pathStart).replace(/%23/i, "#");

try {
  if (grant) {
    history.replaceState(
      history.state,
      "",
      location.pathname + location.search,
    );
    await redeemGrant(grant);
  }
  location.replace(location.pathname + targetPath);
} catch (error) {
  const heading = document.createElement("h1");
  heading.textContent =
    error instanceof Error ? error.message : "Authentication failed.";
  document.body.appendChild(heading);
}

async function redeemGrant(grant: string) {
  const response = await fetch("/__auth/consume", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ route, grant }),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.message || "Authentication failed.");
  }
}
