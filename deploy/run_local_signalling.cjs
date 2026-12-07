const path = require("node:path");
const fs = require("node:fs");
const http = require("node:http");

const infrastructure = process.argv[2];
if (!infrastructure || !path.isAbsolute(infrastructure)) {
    throw new Error("Pass the absolute path to a built UE5.7 PixelStreamingInfrastructure checkout.");
}

const { SignallingServer } = require(path.join(infrastructure, "Signalling"));
const host = "127.0.0.1";
const readyFile = process.argv[3];
if (readyFile) {
    const player = http.createServer();
    const streamer = http.createServer();
    new SignallingServer({
        httpServer: player,
        streamerPort: 0,
        streamerWsOptions: { port: undefined, server: streamer },
        peerOptions: { iceServers: [] },
        playerKeepaliveTimeout: 20000,
    });
    const listen = (server) => new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, host, () => resolve(server.address().port));
    });
    Promise.all([listen(player), listen(streamer)]).then(([player, streamer]) => {
        fs.writeFileSync(readyFile + ".tmp", JSON.stringify({ player, streamer }));
        fs.renameSync(readyFile + ".tmp", readyFile);
    }).catch((error) => {
        console.error(error);
        process.exit(1);
    });
} else {
    new SignallingServer({
        playerPort: 8880,
        streamerPort: 8888,
        playerWsOptions: { host },
        streamerWsOptions: { host },
        peerOptions: { iceServers: [] },
    });
}
