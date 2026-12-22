import { Image } from "expo-image";
import { type ReactNode, useRef, useState } from "react";
import {
  Animated,
  Pressable,
  type StyleProp,
  StyleSheet,
  View,
  type ViewStyle,
} from "react-native";
import { press, radius, space, useTheme } from "@/theme";

const TRACK_WIDTH = 36;

/** A sideways row. A short track under it shows that the row scrolls and where it is. */
export function ScrollTrackRow({
  children,
  edgeInset = 0,
  style,
}: {
  children: ReactNode;
  /** The parent's side padding. Items line up with it at rest and scroll through it. */
  edgeInset?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme().theme;
  const scrollX = useRef(new Animated.Value(0)).current;
  const [viewWidth, setViewWidth] = useState(0);
  const [contentWidth, setContentWidth] = useState(0);

  const overflow = contentWidth - viewWidth;
  const scrolls = viewWidth > 0 && overflow > 1;
  const thumbWidth = scrolls
    ? Math.max(10, Math.round((TRACK_WIDTH * viewWidth) / contentWidth))
    : TRACK_WIDTH;
  const thumbX = scrollX.interpolate({
    inputRange: [0, Math.max(overflow, 1)],
    outputRange: [0, TRACK_WIDTH - thumbWidth],
    extrapolate: "clamp",
  });

  return (
    <View style={style}>
      <Animated.ScrollView
        horizontal
        keyboardShouldPersistTaps="handled"
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -edgeInset }}
        contentContainerStyle={[styles.row, { paddingHorizontal: edgeInset }]}
        onLayout={(e) => setViewWidth(e.nativeEvent.layout.width)}
        onContentSizeChange={(width) => setContentWidth(width)}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], {
          useNativeDriver: true,
        })}
        scrollEventThrottle={16}
      >
        {children}
      </Animated.ScrollView>
      {scrolls ? (
        <View
          style={[styles.stripTrack, { backgroundColor: colors.separator }]}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Animated.View
            style={[
              styles.stripThumb,
              {
                width: thumbWidth,
                backgroundColor: colors.textTertiary,
                transform: [{ translateX: thumbX }],
              },
            ]}
          />
        </View>
      ) : null}
    </View>
  );
}

export function PhotoStrip({
  images,
  onOpen,
  photoWidth = 172,
  edgeInset,
  style,
}: {
  images: string[];
  onOpen: (index: number) => void;
  photoWidth?: number;
  edgeInset?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors, motion } = useTheme().theme;

  return (
    <ScrollTrackRow edgeInset={edgeInset} style={style}>
      {images.map((uri, index) => (
        <Pressable
          key={uri}
          onPress={() => onOpen(index)}
          style={({ pressed }) => [
            styles.thumbnailWrap,
            { borderColor: colors.separator },
            pressed && press,
          ]}
          accessibilityRole="button"
        >
          <Image
            source={{ uri }}
            style={[styles.thumbnail, { width: photoWidth, backgroundColor: colors.surfaceMuted }]}
            contentFit="cover"
            transition={motion.normal}
            accessibilityLabel={`Image ${index + 1} of ${images.length}`}
          />
        </Pressable>
      ))}
    </ScrollTrackRow>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    gap: space.sm,
  },
  thumbnailWrap: {
    borderRadius: radius.md,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
  },
  thumbnail: {
    aspectRatio: 4 / 3,
    borderRadius: radius.md,
  },
  stripTrack: {
    alignSelf: "center",
    width: TRACK_WIDTH,
    height: 3,
    borderRadius: 1.5,
    marginTop: space.sm,
    overflow: "hidden",
  },
  stripThumb: {
    height: 3,
    borderRadius: 1.5,
  },
});
