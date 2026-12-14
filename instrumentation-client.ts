import { initBotId } from "botid/client/core";

// Vercel BotID: invisible bot check on the endpoints that cost money or
// send email. Each route also calls checkBotId() server-side.
// /api/views is left out on purpose: it is sent with sendBeacon, which
// can't carry the BotID headers.
initBotId({
  protect: [
    { path: "/api/ask", method: "POST" },
    { path: "/api/digest/subscribe", method: "POST" },
  ],
});
