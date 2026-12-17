const KEY = "pocket.app.session";
export async function readToken() {
  return typeof sessionStorage === "undefined"
    ? null
    : sessionStorage.getItem(KEY);
}
export async function saveToken(token: string) {
  sessionStorage.setItem(KEY, token);
}
export async function removeToken() {
  sessionStorage.removeItem(KEY);
}
