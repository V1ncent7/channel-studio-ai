import {mkdir, writeFile} from "node:fs/promises";
import path from "node:path";

export type TraceEntry = {
  at: string;
  step: string;
  message: string;
  data?: unknown;
};

export class TraceWriter {
  readonly filePath: string;
  private readonly entries: TraceEntry[] = [];
  private pendingWrite: Promise<void> = Promise.resolve();

  constructor(filePath: string) {
    this.filePath = filePath;
  }

  async log(step: string, message: string, data?: unknown): Promise<void> {
    this.entries.push({
      at: new Date().toISOString(),
      step,
      message,
      data
    });

    const snapshot = JSON.stringify(this.entries, null, 2);
    this.pendingWrite = this.pendingWrite
      .then(() => writeFile(this.filePath, `${snapshot}\n`, "utf8"))
      .catch(() => {/* swallow write errors to avoid breaking the pipeline */});
    await this.pendingWrite;
  }
}

export const createTraceWriter = async (stem: string): Promise<TraceWriter> => {
  const traceDir = path.resolve("out", "traces");
  await mkdir(traceDir, {recursive: true});
  const tracePath = path.join(traceDir, `${stem}.trace.json`);
  const writer = new TraceWriter(tracePath);
  await writer.log("trace", "Trace started.", {
    stem
  });
  return writer;
};
