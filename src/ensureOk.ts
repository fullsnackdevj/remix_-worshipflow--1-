// fetch() only rejects when the network fails. Chain this so a server error
// is handled as a failure too: fetch(url, opts).then(ensureOk)
export function ensureOk(res: Response): Response {
  if (!res.ok) throw new Error(`Server returned ${res.status}`);
  return res;
}
