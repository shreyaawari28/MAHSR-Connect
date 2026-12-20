import type { NavigatorScreenParams } from '@react-navigation/native';
import { CoachClass, TrainSearchResult } from '../types/models';

export type RootStackParamList = {
  SplashOnboarding: undefined;
  MainTabs: NavigatorScreenParams<MainTabParamList> | undefined;
  TrainSearchResults: {
    fromCode: string;
    toCode: string;
    date: string;
    passengers: number;
  };
  TrainDetails: {
    train: TrainSearchResult;
    passengers: number;
  };
  CoachSeatSelection: {
    train: TrainSearchResult;
    passengers: number;
    initialClass?: CoachClass;
  };
  BookingConfirmation: {
    bookingId: string;
  };
  QrTicket: {
    bookingId: string;
  };
  PlatformBoarding: {
    bookingId: string;
  };
  NotificationCentre: undefined;
};

export type MainTabParamList = {
  HomeTab: undefined;
  TicketsTab: undefined;
  StationTab: { stationCode?: string; bookingId?: string } | undefined;
  JourneyTab: { bookingId?: string } | undefined;
  ProfileTab: undefined;
};
