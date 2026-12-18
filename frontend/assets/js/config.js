/* Date-a-Stranger Runtime Configuration
   - Leave empty ("") when running locally or when serving frontend + backend from the same Hugging Face Space.
   - When deploying frontend/ to Cloudflare Pages and server/ to Hugging Face Spaces, set this to your Space's WebSocket URL:
     window.DAS_WS_URL = "wss://YOUR-USERNAME-YOUR-SPACE.hf.space/ws";
*/
window.DAS_WS_URL = window.DAS_WS_URL || "";
