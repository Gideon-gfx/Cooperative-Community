export async function registerIosPushNotifications(): Promise<string | null> {
  throw new Error('Push notifications are available in the iOS app only.');
}

export async function unregisterPushNotifications(): Promise<void> {}
