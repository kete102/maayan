export function GET(request: Request) {
	return Response.redirect(new URL("/products/origen", request.url), 307);
}
