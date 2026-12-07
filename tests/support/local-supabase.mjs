import process from "node:process";

export function usesLocalSupabase() {
	const localUrl = /^http:\/\/(localhost|127\.0\.0\.1):54321\/?$/;
	return (
		localUrl.test(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "") &&
		localUrl.test(process.env.PUBLIC_SUPABASE_URL ?? "")
	);
}
