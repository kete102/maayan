import process from "node:process";
import { processOrderNotifications } from '@/services/order-notifications';

const result = await processOrderNotifications();
console.log(result);

if (result.claimFailures > 0) {
	process.exitCode = 1;
}
