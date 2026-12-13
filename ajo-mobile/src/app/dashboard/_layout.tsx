import { Text, View } from 'react-native';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../auth/AuthContext';
import { NotificationBell } from '../../components/NotificationBell';
import { colors, fonts } from '../../theme';

type TabItem = {
  name: 'index' | 'ajo' | 'food' | 'events' | 'trust' | 'users';
  title?: string;
  key?: string;
  hidden?: boolean;
  activeIcon: React.ComponentProps<typeof Ionicons>['name'];
  inactiveIcon: React.ComponentProps<typeof Ionicons>['name'];
};

const MEMBER_TABS: TabItem[] = [
  { name: 'index', key: 'tabHome', activeIcon: 'home', inactiveIcon: 'home-outline' },
  { name: 'ajo', key: 'tabMoney', activeIcon: 'wallet', inactiveIcon: 'wallet-outline' },
  { name: 'food', key: 'tabFood', activeIcon: 'basket', inactiveIcon: 'basket-outline' },
  { name: 'events', key: 'tabEvents', activeIcon: 'gift', inactiveIcon: 'gift-outline' },
  { name: 'trust', hidden: true, activeIcon: 'shield-checkmark', inactiveIcon: 'shield-checkmark-outline' },
  { name: 'users', hidden: true, activeIcon: 'people', inactiveIcon: 'people-outline' },
];

const ADMIN_TABS: TabItem[] = [
  { name: 'index', title: 'Overview', activeIcon: 'grid', inactiveIcon: 'grid-outline' },
  { name: 'trust', title: 'Trust Board', activeIcon: 'shield-checkmark', inactiveIcon: 'shield-checkmark-outline' },
  { name: 'users', title: 'Users', activeIcon: 'people', inactiveIcon: 'people-outline' },
  { name: 'events', title: 'Events/help', activeIcon: 'calendar', inactiveIcon: 'calendar-outline' },
];

// Full app name in the header: "CO-OPERATIVE COMMUNITY" over "CC-ÀJỌ".
function BrandTitle() {
  return (
    <View>
      <Text style={{ color: colors.gold, fontFamily: fonts.mono, fontSize: 10, letterSpacing: 1.5 }}>CO-OPERATIVE COMMUNITY</Text>
      <Text style={{ color: colors.cream, fontFamily: fonts.display, fontSize: 18 }}>CC-ÀJỌ</Text>
    </View>
  );
}

export default function DashboardTabs() {
  const { t: tr, user } = useAuth();
  const tabs = user?.role === 'ADMIN' ? ADMIN_TABS : MEMBER_TABS;
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: colors.cocoaNight },
        headerTintColor: colors.cream,
        headerTitleStyle: { fontFamily: fonts.display, fontSize: 16 },
        headerRight: () => <NotificationBell />,
        tabBarStyle: { backgroundColor: colors.cream, height: 84, paddingTop: 8, paddingBottom: 10, borderWidth: 1.5, borderBottomWidth: 0, borderColor: colors.cocoa, borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: 'hidden', shadowColor: colors.cocoa, shadowOpacity: 0.15, shadowRadius: 10, shadowOffset: { width: 0, height: -3 }, elevation: 12 },
        tabBarActiveTintColor: colors.zobo,
        tabBarInactiveTintColor: colors.cocoa,
      }}
    >
      {tabs.map((tab) => {
        const title = tab.hidden ? '' : tab.title ?? (tab.key ? tr(tab.key) : '');
        return (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{
            ...(tab.hidden ? { href: null } : {}),
            title: tab.name === 'index' && !tab.title ? 'CC-ÀJỌ' : title,
            ...(tab.name === 'index' ? { headerTitle: () => <BrandTitle /> } : {}),
            tabBarIcon: ({ focused }) => <Ionicons name={focused ? tab.activeIcon : tab.inactiveIcon} size={26} color={focused ? colors.zobo : colors.cocoa} />,
            tabBarLabel: ({ color }) => (
              <View style={{ alignItems: 'center' }}>
                <Text style={{ color, fontFamily: fonts.bodyBold, fontSize: 13 }}>{title}</Text>
              </View>
            ),
          }}
        />
        );
      })}
    </Tabs>
  );
}
