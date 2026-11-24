export const secureStorage = {
  async getItemAsync(key: string) {
    return typeof window === 'undefined' ? null : window.localStorage.getItem(key);
  },
  async setItemAsync(key: string, value: string) {
    if (typeof window !== 'undefined') window.localStorage.setItem(key, value);
  },
  async deleteItemAsync(key: string) {
    if (typeof window !== 'undefined') window.localStorage.removeItem(key);
  },
};
