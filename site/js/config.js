// Site configuration.
window.CONFIG = {
  // URL of the deployed Cloudflare Worker (see worker/SETUP.md), e.g.
  // "https://012-life-upload.<subdomain>.workers.dev". Empty = uploads show
  // a "send photos to the owner" fallback instead of the upload form.
  WORKER_URL: "",
  // Shown when WORKER_URL is empty.
  OWNER_CONTACT: "Pošli fotky Ondrovi (WhatsApp / mail) a on je sem přidá.",
};
