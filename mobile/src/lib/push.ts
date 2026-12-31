import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { api } from './api';

const projectId: string | undefined = Constants.expoConfig?.extra?.eas?.projectId;
let registered: string | null = null;

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldPlaySound: true, shouldSetBadge: false, shouldShowBanner: true, shouldShowList: true }),
});

/** Asks for permission and tells the server where to send notifications. The app works without them. */
export async function registerPhone() {
  if (!projectId) return; // not set up yet, see SETUP.md
  try {
    // Android asks for permission only once a channel exists.
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Tasks and notes', importance: Notifications.AndroidImportance.HIGH,
    });
    const { status } = await Notifications.requestPermissionsAsync();
    if (status !== 'granted') return;
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
    await api.post('/push/devices', { token: data });
    registered = data;
  } catch (err) {
    console.warn(`Notifications are off: ${(err as Error).message}`);
  }
}

export async function unregisterPhone() {
  if (!registered) return;
  const token = registered;
  registered = null;
  await api.delete('/push/devices', { token })
    // Without a connection, make the address itself useless.
    .catch(() => Notifications.unregisterForNotificationsAsync().catch(() => {}));
}
