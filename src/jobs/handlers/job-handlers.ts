import { JobType } from "@prisma/client";
import { Logger } from "@nestjs/common";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const randomMs = (min: number, max: number) =>
  Math.floor(Math.random() * (max - min + 1)) + min;

// Type definition for a progress reporting function that takes a progress percentage and returns a Promise<void>
export type ProgressFn = (progress: number) => Promise<void>;

// Simulated job execution function that handles different job types and reports progress
export async function executeJob(
  type: JobType,
  payload: any,
  onProgress: ProgressFn,
): Promise<Record<string, unknown>> {
  switch (type) {
    case JobType.EMAIL: // Simulate email sending with a random delay and return a message ID
      await sleep(randomMs(1000, 3000));

      const emailId = `email_${Date.now()}`;

      Logger.log(`Simulated sending email ${emailId} to ${payload.to ?? "unknown recipient"}`);

      return { messageId: emailId, to: payload.to ?? null };
    case JobType.WEBHOOK:
      await sleep(randomMs(1000, 2000));

      if (Math.random() < 0.2) throw new Error("Simulated webhook failure");

      Logger.log(`Simulated sending webhook to ${payload.url ?? "unknown URL"}`);

      return { statusCode: 200, url: payload.url ?? null };
    case JobType.REPORT: // Simulate report generation with a random delay and return a file URL
      await sleep(randomMs(3000, 5000));

      const file = `https://files.example.test/reports/report_${Date.now()}.pdf`;

      Logger.log(`Simulated generating report and saving to ${file}`);

      return {
        fileUrl: file,
      };
    case JobType.BATCH: {
      // Simulate batch processing with progress reporting for each item in the payload
      let processed = 0;
      const items: unknown[] = Array.isArray(payload.items)
        ? payload.items
        : [];

      for (const item of items) {
        await sleep(150);

        processed += 1;

        await onProgress(
          items.length ? Math.round((processed / items.length) * 100) : 100,
        );
      }

      return { processed, total: items.length };
    }
    default:
      throw new Error(`Unsupported job type: ${type}`);
  }
}
