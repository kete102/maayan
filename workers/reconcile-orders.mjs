import process from "node:process";
import { reconcileCheckoutOrders } from "@/services/checkout-reconciliation";

const result = await reconcileCheckoutOrders();
console.log(result);

if (result.claimFailures > 0) {
	process.exitCode = 1;
}
