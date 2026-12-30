import "dotenv/config";
import { createPublicGuestBridgeServer } from "./src/publicGuestBridgeServer.js";

const port = Number.parseInt(process.env.PORT || "10000", 10);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PORT is invalid.");
const app = createPublicGuestBridgeServer();
app.listen(port, "0.0.0.0", () => console.log(`Public guest bridge listening on port ${port}`));
