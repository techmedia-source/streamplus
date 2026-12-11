import http from "node:http";
import https from "node:https";
import type { AddressInfo } from "node:net";
import jpeg from "jpeg-js";

/**
 * A small test server that answers like the StreamHub REST API 3.3.0 on the endpoints the Agent
 * uses, with realistic data. It can be slow, switched off, answer with a missing field, refuse
 * the key, and it records every call so that tests can prove what was never called.
 */
export interface FakeLink {
  name: string;
  rx_bitrate: number;
  rtt: number;
  rx_percent_lost: number;
}

export interface FakeInput {
  uid: string;
  name: string;
  displayName: string;
  channelStatus: number;
  connectionStatus: number;
  recorderStatus: number;
  links: FakeLink[];
  delay: number;
  videoCappedBitrate: number;
  rxPackets: number;
  rxLost: number;
  /** Lost packets added at every read of streamStats (1000 packets arrive each time). */
  lossPerRead: number;
}

export interface FakeOutput {
  uid: string;
  name: string;
  status: number;
  input: string;
  mode?: string;
}

export interface HubCall {
  method: string;
  /** Generic path, such as /inputs/{id}/live/{action}. */
  endpoint: string;
  path: string;
  mutating: boolean;
}

const ROUTES: { method: string; pattern: RegExp; endpoint: string; mutating: boolean }[] = [
  { method: "GET", pattern: /^\/$/, endpoint: "/", mutating: false },
  { method: "GET", pattern: /^\/config$/, endpoint: "/config", mutating: false },
  { method: "GET", pattern: /^\/inputs$/, endpoint: "/inputs", mutating: false },
  { method: "GET", pattern: /^\/outputs$/, endpoint: "/outputs", mutating: false },
  { method: "GET", pattern: /^\/inputs\/(\d+)\/live\/info$/, endpoint: "/inputs/{id}/live/info", mutating: false },
  { method: "GET", pattern: /^\/inputs\/(\d+)\/linkStats$/, endpoint: "/inputs/{id}/linkStats", mutating: false },
  { method: "GET", pattern: /^\/inputs\/(\d+)\/streamStats$/, endpoint: "/inputs/{id}/streamStats", mutating: false },
  { method: "GET", pattern: /^\/inputs\/(\d+)\/preview$/, endpoint: "/inputs/{id}/preview", mutating: false },
  { method: "GET", pattern: /^\/inputs\/(\d+)\/files$/, endpoint: "/inputs/{id}/files", mutating: false },
  { method: "GET", pattern: /^\/inputs\/(\d+)\/files\/(.+)$/, endpoint: "/inputs/{id}/files/{filePath}", mutating: false },
  { method: "GET", pattern: /^\/inputs\/(\d+)\/live\/(start|stop|eject)$/, endpoint: "/inputs/{id}/live/{action}", mutating: true },
  { method: "POST", pattern: /^\/inputs\/(\d+)\/live\/latency$/, endpoint: "/inputs/{id}/live/latency", mutating: true },
  { method: "POST", pattern: /^\/inputs\/(\d+)\/live\/bitrate$/, endpoint: "/inputs/{id}/live/bitrate", mutating: true },
  { method: "GET", pattern: /^\/inputs\/(\d+)\/record\/(start|stop)$/, endpoint: "/inputs/{id}/record/{action}", mutating: true },
  { method: "GET", pattern: /^\/inputs\/(\d+)\/streamhubRecord\/(start|stop)$/, endpoint: "/inputs/{id}/streamhubRecord/{action}", mutating: true },
  { method: "GET", pattern: /^\/inputs\/(\d+)\/playStream\/(\d+)\/(enable|disable)$/, endpoint: "/inputs/{id}/playStream/{output}/{action}", mutating: true },
  { method: "GET", pattern: /^\/inputs\/(\d+)\/playIPStream\/([^/]+)\/(enable|disable)$/, endpoint: "/inputs/{id}/playIPStream/{output}/{action}", mutating: true },
  { method: "GET", pattern: /^\/inputs\/(\d+)\/forward\/start\/(.+)$/, endpoint: "/inputs/{id}/forward/start/{filePath}", mutating: true },
  { method: "GET", pattern: /^\/inputs\/(\d+)\/forward\/stop$/, endpoint: "/inputs/{id}/forward/stop", mutating: true },
];

export function makeJpeg(width: number, height: number, noise: boolean): Buffer {
  const data = Buffer.alloc(width * height * 4);
  for (let index = 0; index < data.length; index += 4) {
    data[index] = noise ? Math.floor(Math.random() * 256) : 40;
    data[index + 1] = noise ? Math.floor(Math.random() * 256) : 90;
    data[index + 2] = noise ? Math.floor(Math.random() * 256) : 160;
    data[index + 3] = 255;
  }
  return jpeg.encode({ width, height, data }, noise ? 95 : 70).data;
}

export const HUB_KEY = "hubkey-9f2c7d41aa0be5-1741698365749";

export function fakeInput(index: number, overrides: Partial<FakeInput> = {}): FakeInput {
  return {
    uid: `uid-in-${index}`,
    name: `IN${index}`,
    displayName: `Unità ${index}`,
    channelStatus: 1,
    connectionStatus: 1,
    recorderStatus: 1,
    links: [
      { name: "Cellular 1", rx_bitrate: 1800, rtt: 62, rx_percent_lost: 0 },
      { name: "Cellular 2", rx_bitrate: 1500, rtt: 85, rx_percent_lost: 1 },
      { name: "Ethernet", rx_bitrate: 2600, rtt: 21, rx_percent_lost: 0 },
    ],
    delay: 1200,
    videoCappedBitrate: 5000,
    rxPackets: 100_000,
    rxLost: 0,
    lossPerRead: 0,
    ...overrides,
  };
}

export class FakeStreamHub {
  apiKey = HUB_KEY;
  inputs: FakeInput[] = [];
  sdi: FakeOutput[] = [];
  ndi: FakeOutput[] = [];
  ip: FakeOutput[] = [];
  calls: HubCall[] = [];
  /** Every answer waits this long. */
  slowMs = 0;
  /** A required field left out of GET /inputs. */
  omitInputField: string | null = null;
  previewJpeg: Buffer = makeJpeg(160, 90, false);
  /** How long a live takes to start after the call was accepted. */
  startDelayMs = 0;
  /** `live/start` is answered 200 but the state never changes. */
  ignoreStart = false;
  /** State changes before this delayed action response (timeout tests). */
  liveResponseDelayMs = 0;
  port = 0;
  private server: http.Server | null = null;

  constructor(private readonly tls?: { key: string; cert: string }) {}

  get mutatingCalls(): HubCall[] {
    return this.calls.filter((call) => call.mutating);
  }

  async start(): Promise<void> {
    const handler = (request: http.IncomingMessage, response: http.ServerResponse) => void this.handle(request, response);
    this.server = this.tls ? https.createServer(this.tls, handler) : http.createServer(handler);
    await new Promise<void>((resolve) => this.server?.listen(this.port, "127.0.0.1", resolve));
    this.port = (this.server.address() as AddressInfo).port;
  }

  async stop(): Promise<void> {
    const server = this.server;
    this.server = null;
    if (!server) return;
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  private async handle(request: http.IncomingMessage, response: http.ServerResponse): Promise<void> {
    const url = new URL(request.url ?? "/", "http://hub");
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const send = (status: number, body: unknown) => {
      response.writeHead(status, { "content-type": "application/json", "cache-control": "no-cache" });
      response.end(JSON.stringify(body));
    };
    if (this.slowMs > 0) await new Promise((resolve) => setTimeout(resolve, this.slowMs));
    const route = ROUTES.find((entry) => entry.method === request.method && entry.pattern.test(url.pathname));
    this.calls.push({
      method: request.method ?? "",
      endpoint: route?.endpoint ?? "(unknown)",
      path: url.pathname,
      mutating: route?.mutating ?? true,
    });
    if (url.searchParams.get("api_key") !== this.apiKey) return send(401, { message: "Unauthorized (wrong api key)" });
    if (!route) return send(404, { message: "Not found" });
    const match = route.pattern.exec(url.pathname) ?? [];
    const links = (resource: string) => [{ resource, uri: url.pathname }];

    switch (route.endpoint) {
      case "/":
        return send(200, {
          identifier: "StreamHub", hardwareIdentifier: "SH-0042", version: "3.6.2", product: "StreamHub", brand: "Haivision",
          nbChannel: 16, nbOutput: 4, NDIOutput: 2, NDIInput: 0, WebRTCInput: 0, allowedIpOutputs: 8, enabled4K: true,
          isDocker: false, allowedEncoders: 2, enabledAES: true, isoVersion: "2.4.0", initializationDone: true,
          serverReady: true, abusProxyTcpPort: 9000, abusAPIVersion: "3.3.0", configTooBig: false, _links: links("main"),
        });
      case "/config":
        return send(200, { ftp: { password: "ftp-secret-do-not-read" }, _links: links("config") });
      case "/inputs":
        return send(200, {
          channels: this.inputs.map((input) => {
            const row: Record<string, unknown> = {
              channelStatus: input.channelStatus, playbackStatus: -1, connectionStatus: input.connectionStatus,
              recorderStatus: input.recorderStatus, recorderTooltip: "", uid: input.uid, routeName: "", name: input.name,
              inputInfo: "1080i50 - AAC", product: "PRO380", connectedLinks: input.links.length, message: "",
              missionId: "", locationStatus: "OK", latitude: "45.4642", longitude: "9.1900", displayName: input.displayName,
              familyName: "PRO3", firmwareName: "4.2.1", version: "4.2.1", hardwareIdentifier: `HW-${input.uid}`,
              remoteControl: 1, identifier: input.name,
            };
            if (this.omitInputField) delete row[this.omitInputField];
            return row;
          }),
          _links: links("inputs"),
        });
      case "/outputs": {
        const row = (output: FakeOutput) => ({
          uid: output.uid, enable: true, lockstate: false, name: output.name, status: output.status, message: "",
          input: output.input, inputIdentifier: output.input, identifier: "", channelSourceIndex: 0,
        });
        return send(200, {
          output: this.sdi.map(row),
          NDIOutput: this.ndi.map(row),
          IPoutput: this.ip.map((output, index) => ({ ...row(output), configKey: index + 1, mode: output.mode ?? "SRT", destinations: "" })),
          _links: links("outputs"),
        });
      }
    }

    const input = this.inputs[Number(match[1]) - 1];
    if (!input || (input.connectionStatus !== 1 && route.endpoint !== "/inputs/{id}/playStream/{output}/{action}")) {
      return send(404, { message: "Input not found / offline" });
    }
    switch (route.endpoint) {
      case "/inputs/{id}/live/info":
        return send(200, {
          liveInfo: {
            videoBitrateMode: "VBR", resolution: "HDTV_1080I", audioChannelMode: "STEREO", delay: input.delay,
            videoCappedBitrate: input.videoCappedBitrate, videoMinBitrate: 500, videoMaxBitrate: 10000,
            liveMinLatency: 500, liveMaxLatency: 5000, liveProfileID: "1", videoInput: "SDI", videoFrequency: "FR_50_HZ",
          },
          _links: links("liveInfo"),
        });
      case "/inputs/{id}/linkStats":
        return send(200, {
          links_stats: input.links.map((link) => ({
            name: link.name, itf_name: link.name.toLowerCase().replace(" ", ""), rx_bitrate: link.rx_bitrate, tx_bitrate: 12,
            rtt: link.rtt, owdR: Math.round(link.rtt / 2), rx_percent_lost: link.rx_percent_lost, rx_lost_nb_packets: 3,
            tx_percent_lost: 0, tx_lost_nb_packets: 0, recv_packets: 90000, recv_bytes: 110000000, send_packets: 400, send_bytes: 30000,
          })),
          _links: links("linkStats"),
        });
      case "/inputs/{id}/streamStats": {
        input.rxPackets += 1000;
        input.rxLost += input.lossPerRead;
        const entry = {
          name: "ip", rx_bitrate: 5900, rx_fec_bitrate: 0, rx_fec_corrected: 0, rx_fec_corr_percent: 0,
          rx_packets: input.rxPackets, rx_bytes: input.rxPackets * 1300, rx_drop_packets: 0, rx_lost_packets: input.rxLost,
          rx_retrans_packets: 12, tx_bitrate: 20, tx_packets: 900, tx_bytes: 80000, tx_drop_packets: 0, tx_lost_packets: 0,
          tx_retrans_packets: 4,
        };
        return send(200, { ip: [entry], video: [{ ...entry, name: "video" }], audio: [], "mpegts-down": [], "mpegts-up": [], _links: links("streamStats") });
      }
      case "/inputs/{id}/preview":
        return send(200, {
          inputId: Number(match[1]),
          thumbnail: this.previewJpeg.toString("base64"),
          audioLevels: [{ peak: -12, decay: -20 }, { peak: -14, decay: -22 }],
        });
      case "/inputs/{id}/files":
        return send(200, { mass_storage_list: [{ name: "SDCARD", type: "SDCARD", readonly: false }] });
      case "/inputs/{id}/files/{filePath}":
        return send(200, { res_array: [{ filename: "clip001.mp4", filetype: "regularFile", fileSize: "1048576", readonly: false }] });
      case "/inputs/{id}/live/{action}": {
        const action = match[2];
        const apply = () => {
          if (action === "start") input.channelStatus = 2;
          else if (action === "stop") input.channelStatus = 1;
          else {
            input.channelStatus = 0;
            input.connectionStatus = 0;
          }
        };
        if (action === "start" && this.ignoreStart) return send(200, { res: 0, _links: links("live") });
        if (action === "start" && this.startDelayMs > 0) setTimeout(apply, this.startDelayMs);
        else apply();
        if (this.liveResponseDelayMs > 0) await new Promise((resolve) => setTimeout(resolve, this.liveResponseDelayMs));
        return send(200, { res: 0, _links: links("live") });
      }
      case "/inputs/{id}/live/latency":
      case "/inputs/{id}/live/bitrate": {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as { value?: unknown };
        if (typeof body.value !== "number") return send(400, { message: "Bad Request (wrong params)" });
        if (route.endpoint.endsWith("latency")) input.delay = body.value;
        else input.videoCappedBitrate = body.value;
        return send(200, { _links: links("live") });
      }
      case "/inputs/{id}/record/{action}":
        return send(200, { res: 0 });
      case "/inputs/{id}/streamhubRecord/{action}":
        input.recorderStatus = match[2] === "start" ? 4 : 1;
        return send(200, { res: 0 });
      case "/inputs/{id}/playStream/{output}/{action}": {
        const output = this.sdi[Number(match[2]) - 1];
        if (!output) return send(404, { message: "Invalid physical output" });
        output.input = match[3] === "enable" ? input.uid : "";
        output.status = match[3] === "enable" ? 2 : 0;
        return send(200, { res: 0 });
      }
      case "/inputs/{id}/playIPStream/{output}/{action}": {
        const output = this.ip.find((row) => row.name === decodeURIComponent(match[2] ?? ""));
        if (!output) return send(404, { message: "Invalid params" });
        output.input = match[3] === "enable" ? input.uid : "";
        output.status = match[3] === "enable" ? 2 : 1;
        return send(200, { res: 0 });
      }
      default:
        return send(200, { res: 0 });
    }
  }
}
