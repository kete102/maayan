// Test-only helper. Read the payload and browser cookie from files rather than
// passing sensitive values on the command line.
import { createHash, createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import process from "node:process";

const [payloadPath, cookiePath] = process.argv.slice(2);
const payload = JSON.parse(readFileSync(payloadPath, "utf8"));
const cookie = readFileSync(cookiePath, "utf8")
	.split("\n")
	.find((line) => line.split("\t")[5] === "maayan_checkout");
const browserSecret = cookie?.split("\t")[6];
const accessSecret = process.env.CHECKOUT_ACCESS_TOKEN_SECRET;
const requestSecret = process.env.CHECKOUT_REQUEST_HASH_SECRET;

if (
	!/^[a-f0-9]{64}$/.test(browserSecret ?? "") ||
	!accessSecret ||
	!requestSecret
) {
	throw new Error("Missing test cookie or checkout secrets");
}

const token = createHmac("sha256", accessSecret)
	.update(
		JSON.stringify([
			"maayan:order-access:v1",
			payload.checkoutAttemptId.toLowerCase(),
			browserSecret,
		])
	)
	.digest("base64url");
const request = {
	version: 2,
	productId: payload.productId.toLowerCase(),
	quantity: payload.quantity,
	country: payload.country,
	postalCode: payload.postalCode.trim(),
	discountCode: payload.discountCode?.trim() || null,
	customer: payload.customer,
	shippingAddress: {
		...payload.shippingAddress,
		addressLine2: payload.shippingAddress.addressLine2 || null,
	},
};

console.log(createHash("sha256").update(token).digest("hex"));
console.log(
	createHmac("sha256", requestSecret)
		.update(JSON.stringify(request))
		.digest("hex")
);
