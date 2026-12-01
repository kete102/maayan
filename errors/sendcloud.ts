export class SendcloudError extends Error {
	readonly status: number | undefined;

	constructor(message: string, status?: number, options?: ErrorOptions) {
		super(message, options);

		this.name = "SendcloudError";
		this.status = status;
	}
}
