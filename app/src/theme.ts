import { Platform } from 'react-native';

// Palette: Oxblood and Cream.
// wine = the dark base colour (headers, dark tiles, active chips).
// gold = the single accent (main buttons, prices, stars).
// cream = the paper background. surface = cards on top of it.
export const colors = {
  wine: '#5A1F2B',
  wineSoft: '#73303C',
  gold: '#B98A3E',
  goldSoft: '#F1E4C9',
  cream: '#F4EDE1',
  surface: '#FFFDF8',
  border: '#E4D8C2',
  borderStrong: '#D2C2A2',
  text: '#2C1E22',
  textSoft: '#573F45',
  textMuted: '#857072',
  chipBg: '#EDE3D2',
  danger: '#8E2B24',
  dangerSoft: '#F7E6E0',
  success: '#2F6B4F',
  successSoft: '#E4EFE8',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 22,
  xxl: 32,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  pill: 999,
} as const;

export const fontSize = {
  display: 28,
  title: 22,
  heading: 17,
  body: 15,
  small: 13,
  tiny: 11,
} as const;

export const shadow = {
  card: Platform.select({
    ios: {
      shadowColor: '#5A1F2B',
      shadowOpacity: 0.07,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 4 },
    },
    android: { elevation: 2 },
    default: {},
  }),
  raised: Platform.select({
    ios: {
      shadowColor: '#5A1F2B',
      shadowOpacity: 0.16,
      shadowRadius: 18,
      shadowOffset: { width: 0, height: 8 },
    },
    android: { elevation: 6 },
    default: {},
  }),
} as const;
