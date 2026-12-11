import process from "node:process";
import { processWaitlistEmails } from "@/services/waitlist-emails";

const result = await processWaitlistEmails({ batchSize: 10 });
console.log(result);

if (result.failed) {
	process.exitCode = 1;
}
