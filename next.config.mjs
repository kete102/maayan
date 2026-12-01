/** @type {import('next').NextConfig} */
const nextConfig = {
	images: {
		unoptimized: true,
	},
	async headers() {
		return [
			{
				source: "/checkout/recover",
				headers: [
					{ key: "Referrer-Policy", value: "no-referrer" },
					{ key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
					{ key: "X-Frame-Options", value: "DENY" },
				],
			},
		];
	},
};

export default nextConfig;
