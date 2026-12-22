import { Linking } from 'react-native';
import { router } from 'expo-router';

/** Public Apps page uses the browser; internal destinations use Expo Router. */
export function navigateStudyHref(href: string): void {
  if (href.startsWith('https://')) {
    void Linking.openURL(href).catch((error) => console.warn('Could not open Apps page', error));
  } else {
    router.push(href as any);
  }
}
