/**
 * Fetches a real generated photograph for the demo seed data.
 *
 * Gemini's image models are limit-0 on the project's free tier, so the photographs
 * come from a keyless generator instead. Only the generic product prompt below leaves
 * the machine - no project, user or campus detail is ever sent.
 */
const ENDPOINT = 'https://image.pollinations.ai/prompt/';
const RATE_LIMIT_MS = 50_000; // the free tier allows one image per 45s per IP

let lastCall = 0;

async function pace() {
  const wait = lastCall + RATE_LIMIT_MS - Date.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  lastCall = Date.now();
}

/**
 * Returns the generated JPEG. `seed` is fixed per shot so re-running the script
 * reproduces the same photographs instead of reshuffling the demo.
 */
export async function generatePhoto({ prompt, seed, attempts = 4 }) {
  const url = `${ENDPOINT}${encodeURIComponent(prompt)}?width=768&height=768&model=flux&seed=${seed}`;
  let lastError;
  for (let i = 0; i < attempts; i += 1) {
    await pace();
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(300_000) });
      if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 120)}`);
      const body = Buffer.from(await res.arrayBuffer());
      if (body.length < 10_000) throw new Error(`body too small (${body.length} bytes)`);
      return body;
    } catch (error) {
      lastError = error;
      console.log(`  retry ${i + 1}: ${error.message}`);
    }
  }
  throw lastError;
}
