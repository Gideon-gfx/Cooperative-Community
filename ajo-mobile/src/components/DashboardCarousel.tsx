import { useEffect, useRef, useState } from 'react';
import { ImageBackground, Pressable, ScrollView, Text, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';
import { useRouter } from 'expo-router';
import { colors, fonts } from '../theme';

const slides = [
  {
    category: 'GROUP SAVINGS',
    title: 'Save together',
    description: 'Follow contributions, turns and receipts in one shared place.',
    route: '/dashboard/ajo',
    image: require('../../assets/community/savings.jpg'),
  },
  {
    category: 'FOOD POOLS',
    title: 'Buy together',
    description: 'Plan shared food purchases and track orders with your group.',
    route: '/dashboard/food',
    image: require('../../assets/community/food.jpg'),
  },
  {
    category: 'COMMUNITY SUPPORT',
    title: 'Show up for one another',
    description: 'Bring contributions for a person, event or shared need together.',
    route: '/dashboard/events',
    image: require('../../assets/community/community.jpg'),
  },
  {
    category: 'LEARNING TOGETHER',
    title: 'Build skills with clear expectations',
    description: 'Create an apprenticeship plan and follow its milestones.',
    route: '/igba',
    image: require('../../assets/community/apprenticeship.jpg'),
  },
] as const;

export function DashboardCarousel() {
  const router = useRouter();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const [width, setWidth] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (!width) return;
    const timer = setInterval(() => {
      const next = (activeIndex + 1) % slides.length;
      scrollRef.current?.scrollTo({ x: next * width, animated: true });
      setActiveIndex(next);
    }, 6000);
    return () => clearInterval(timer);
  }, [activeIndex, width]);

  const onScrollEnd = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!width) return;
    setActiveIndex(Math.max(0, Math.min(slides.length - 1, Math.round(event.nativeEvent.contentOffset.x / width))));
  };

  return (
    <View style={{ gap: 10 }} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      <Text style={{ color: colors.cocoa, fontFamily: fonts.display, fontSize: 20 }}>Explore community features</Text>
      <View style={{ height: 210, borderRadius: 18, overflow: 'hidden', backgroundColor: colors.cocoaNight }}>
        {width > 0 && (
          <ScrollView
            ref={scrollRef}
            horizontal
            pagingEnabled
            nestedScrollEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={onScrollEnd}
            accessibilityLabel="Swipe to explore community features"
          >
            {slides.map((slide) => (
              <Pressable
                key={slide.category}
                accessibilityRole="button"
                accessibilityLabel={`Explore ${slide.category}: ${slide.title}`}
                onPress={() => router.push(slide.route)}
                style={{ width, height: 210 }}
              >
                <ImageBackground source={slide.image} resizeMode="cover" style={{ flex: 1, justifyContent: 'flex-end' }}>
                  <View pointerEvents="none" style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(27, 16, 13, 0.62)' }} />
                  <View style={{ padding: 18, gap: 6 }}>
                    <Text style={{ color: colors.gold, fontFamily: fonts.bodyBold, fontSize: 12, letterSpacing: 1.4 }}>{slide.category}</Text>
                    <Text style={{ color: colors.cream, fontFamily: fonts.display, fontSize: 20 }}>{slide.title}</Text>
                    <Text style={{ color: colors.white, fontSize: 14, lineHeight: 20 }}>{slide.description}</Text>
                    <Text style={{ color: colors.cream, fontFamily: fonts.bodyBold, textDecorationLine: 'underline' }}>Explore feature  ›</Text>
                  </View>
                </ImageBackground>
              </Pressable>
            ))}
          </ScrollView>
        )}
      </View>
      <View accessibilityRole="radiogroup" accessibilityLabel="Choose a feature" style={{ flexDirection: 'row', justifyContent: 'center', gap: 10 }}>
        {slides.map((slide, index) => (
          <Pressable
            key={slide.category}
            accessibilityRole="radio"
            accessibilityLabel={`Show ${slide.category}`}
            accessibilityState={{ selected: index === activeIndex }}
            onPress={() => {
              scrollRef.current?.scrollTo({ x: index * width, animated: true });
              setActiveIndex(index);
            }}
            style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: index === activeIndex ? colors.primary : colors.border }}
          />
        ))}
      </View>
    </View>
  );
}
