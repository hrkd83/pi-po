import * as SecureStore from "expo-secure-store";
const KEY = "pocket.app.session";
export async function readToken() {
  return SecureStore.getItemAsync(KEY);
}
export async function saveToken(token: string) {
  await SecureStore.setItemAsync(KEY, token);
}
export async function removeToken() {
  await SecureStore.deleteItemAsync(KEY);
}
