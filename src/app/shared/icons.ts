import { addIcons } from 'ionicons';
import {
  arrowForward,
  checkmark,
  chevronForward,
  close,
  homeOutline,
  imagesOutline,
  paperPlaneOutline,
  personOutline,
  trophyOutline,
} from 'ionicons/icons';

/** Registers every icon the app uses once, so shared components can take icons by name. */
export function registerAppIcons(): void {
  addIcons({
    arrowForward,
    checkmark,
    chevronForward,
    close,
    homeOutline,
    imagesOutline,
    paperPlaneOutline,
    personOutline,
    trophyOutline,
  });
}
