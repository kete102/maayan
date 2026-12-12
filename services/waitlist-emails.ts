import { processWaitlistEmail } from "@/lib/email/process-waitlist-email";

interface ProcessWaitlistEmailsOptions {
	batchSize?: number;
}

interface ProcessWaitlistEmailsResult {
	sent: number;
	failed: number;
}

const DEFAULT_BATCH_SIZE = 10;
const MIN_BATCH_SIZE = 1;
const MAX_BATCH_SIZE = 100;

export async function processWaitlistEmails({
	batchSize = DEFAULT_BATCH_SIZE,
}: ProcessWaitlistEmailsOptions = {}): Promise<ProcessWaitlistEmailsResult> {
	let sent = 0;
	let failed = 0;

	if (
		!Number.isInteger(batchSize) ||
		batchSize < MIN_BATCH_SIZE ||
		batchSize > MAX_BATCH_SIZE
	) {
		throw new RangeError("Invalid batch size");
	}

	// Procesar un lote pequeño por ejecución
	for (let i = 0; i < batchSize; i++) {
		const result = await processWaitlistEmail();

		if (result === "none") {
			break;
		}

		if (result === "sent") {
			sent++;
		} else {
			failed++;
		}
	}

	return {
		sent,
		failed,
	};
}
