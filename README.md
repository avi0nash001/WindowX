# WindowWise — Priority-Based Intermittent Network Scheduler

**Team Robo Rangers | Hacker Town**  
**Tagline:** *When the network opens, every byte matters.*

## Phase 1 Status

This repository currently implements **Phase 1: Complete Browser Simulator**, operating entirely client-side with a deterministic seeded simulation engine (`100 ms` ticks), strict unknown-window isolation, stop-and-wait ACK reliability, and side-by-side FIFO vs WindowWise benchmarking.

*(Phase 2 two-laptop WebSocket transport, Phase 3 ECDH/HKDF/AES-GCM security, and Phase 4 hardware/deployment are intentionally deferred pending Phase 1 approval.)*

---

## Project Folder Structure

```text
/
├── index.html                  # Document metadata and Google Fonts (Plus Jakarta Sans, DM Sans, JetBrains Mono)
├── metadata.json               # Application manifest
├── package.json                # Dependencies & scripts
├── src/
│   ├── main.tsx                # React mount
│   ├── index.css               # Tailwind CSS v4 baseline
│   ├── App.tsx                 # Top-bar navigation shell, 5-page routing, simulation loop, localStorage sync
│   ├── core/                   # Pure TypeScript protocol, scheduler, and simulation logic (UI-independent)
│   │   ├── types.ts            # Shared interfaces & enums (L0/L1/L2, packets, commands, metrics)
│   │   ├── prng.ts             # Deterministic Mulberry32 seeded PRNG
│   │   ├── packet.ts           # 10-byte compact L0 binary codec, 20-byte SOS GPS codec, 64B L2 chunking, wire framing
│   │   ├── sensorIntelligence.ts # Rolling mean, frozen Watch baseline, gradual/rapid rise, fault isolation
│   │   ├── transport.ts        # SenderTransport interface (unknown-window isolation) & SimulatedTransport
│   │   ├── schedulers.ts       # Strict FIFO scheduler & WindowWise priority scheduler
│   │   ├── protocol.ts         # Stop-and-wait SenderEngine & deduplicating ReceiverEngine + piggybacked ACKs
│   │   ├── scenarios.ts        # Deterministic Flood Monitoring & Human SOS environment generators
│   │   ├── simulationEngine.ts # DualExperimentEngine, 9 analytical metrics, CSV export
│   │   ├── persistence.ts      # localStorage snapshot serialization & duplicate-safe restoration
│   │   └── windowwise.test.ts  # 15 automated unit tests covering all 20 verification requirements
│   └── components/             # React UI views (5 main pages)
│       ├── LandingPage.tsx
│       ├── SystemOverviewPage.tsx
│       ├── SimulatorPage.tsx
│       ├── DatasetMonitorPanel.tsx
│       ├── PacketExplorerPage.tsx
│       └── ResultsPage.tsx
```

---

## Setup & Run Instructions

```bash
npm install
npm run dev
```

Open `http://localhost:3000` in your browser.

### Run Automated Unit Tests

```bash
npx --yes tsx --test src/core/windowwise.test.ts
```

### Type-check & Production Build

```bash
npm run lint
npm run build
```

---

## Key Technical Design Notes

- **Unknown Connectivity Window Isolation:** `SenderEngine` and schedulers only receive the `SenderTransport` interface (`transmit`, `receiveAck`, `reset`), which exposes zero knowledge of future windows, remaining window time, or channel open/close state.
- **10-Byte Compact L0 Payload:** The 10-byte claim refers strictly to the compact L0 binary application payload (`1B layer/category/severity + 1B deviceId + 2B messageId + 2B scaled sensorValue + 2B scaled rateOfChange + 2B eventTimeOffset`). Total transmitted wire bytes are always displayed separately alongside the 8-byte protocol header, 2-byte transport framing, and authentication overhead (`0 B` in Phase 1).
- **Prototype Thresholds Disclaimer:** Flood Watch (`2.2 m`), Danger (`3.5 m`), rise-rate, and fault-spike thresholds are configurable prototype values for demonstration, not official hydrological or emergency safety standards.
- **Analytical Energy Disclaimer:** Estimated radio energy (`mJ`) is calculated analytically from TX (`120 mW`), RX-wait (`45 mW`), and idle (`2 mW`) tick durations. It is not measured hardware power consumption.

## Known Limitations (Phase 1)

1. **Browser-Local Persistence:** State is persisted in `window.localStorage` (`windowwise_phase1_snapshot_v1`). Clearing browser site data, switching browsers, or exceeding `localStorage` quota (~5 MB) resets stored experiments.
2. **Simulated Channel Only:** Phase 1 uses `SimulatedTransport`; real multi-device WebSocket communication arrives in Phase 2, and cryptographic authentication arrives in Phase 3.
3. **Scenarios Included in Phase 1:** Flood Monitoring and Human SOS (+ GPS continuation) are implemented first per Phase 1 scope; Air Quality and Smart Waste are deferred to Phase 4.
