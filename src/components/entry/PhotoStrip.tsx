import { Image } from "expo-image";
import { type ReactElement, useLayoutEffect, useRef, useState } from "react";
import {
  Animated,
  Pressable,
  type StyleProp,
  StyleSheet,
  View,
  type ViewStyle,
} from "react-native";
import { press, radius, space, useTheme } from "@/theme";
import { rowItemWidth } from "./rowItemWidth";

const TRACK_WIDTH = 36;

/**
 * A sideways row of photos. A short track under it shows that the row scrolls and where it is.
 * Only photos near the visible part are mounted, because an entry can hold many.
 */
export function ScrollTrackRow({
  uris,
  itemWidth,
  renderItem,
  edgeInset = 0,
  style,
}: {
  uris: string[];
  /** The preferred width. The row adjusts it to the screen so that the next item shows. */
  itemWidth: number;
  renderItem: (item: { uri: string; index: number }) => ReactElement;
  /** The parent's side padding. Items line up with it at rest and scroll through it. */
  edgeInset?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme().theme;
  const scrollX = useRef(new Animated.Value(0)).current;
  const rowRef = useRef<View>(null);
  const [rowWidth, setRowWidth] = useState(0);
  const [contentWidth, setContentWidth] = useState(0);

  // Measured before the first paint, so photos do not change size on screen.
  useLayoutEffect(() => {
    rowRef.current?.measure((_x, _y, width) => setRowWidth(width));
  }, []);

  const width = rowItemWidth({
    rowWidth,
    edgeInset,
    gap: space.sm,
    count: uris.length,
    preferred: itemWidth,
  });
  const stride = width + space.sm;
  const viewWidth = rowWidth + edgeInset * 2;
  const overflow = contentWidth - viewWidth;
  const scrolls = rowWidth > 0 && overflow > 1;
  const thumbWidth = scrolls
    ? Math.max(10, Math.round((TRACK_WIDTH * viewWidth) / contentWidth))
    : TRACK_WIDTH;
  const thumbX = scrollX.interpolate({
    inputRange: [0, Math.max(overflow, 1)],
    outputRange: [0, TRACK_WIDTH - thumbWidth],
    extrapolate: "clamp",
  });

  return (
    <View ref={rowRef} style={style} onLayout={(e) => setRowWidth(e.nativeEvent.layout.width)}>
      <Animated.FlatList
        data={uris}
        keyExtractor={(uri) => uri}
        renderItem={({ item, index }) => (
          <View style={{ width, marginRight: index < uris.length - 1 ? space.sm : 0 }}>
            {renderItem({ uri: item, index })}
          </View>
        )}
        getItemLayout={(_, index) => ({
          length: stride,
          offset: edgeInset + stride * index,
          index,
        })}
        initialNumToRender={5}
        windowSize={5}
        horizontal
        scrollEnabled={scrolls}
        keyboardShouldPersistTaps="handled"
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -edgeInset }}
        contentContainerStyle={{ paddingHorizontal: edgeInset }}
        onContentSizeChange={(size) => setContentWidth(size)}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], {
          useNativeDriver: true,
        })}
        scrollEventThrottle={16}
      />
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

/** The photos of an entry: one large photo, or a row of them. */
export function PhotoStrip({
  images,
  onOpen,
  photoWidth = 150,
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

  if (images.length === 1) {
    return (
      <Pressable
        onPress={() => onOpen(0)}
        style={({ pressed }) => [
          styles.singleImageWrap,
          { borderColor: colors.separator },
          style,
          pressed && press,
        ]}
        accessibilityRole="button"
      >
        <Image
          source={{ uri: images[0] }}
          style={[styles.singleImage, { backgroundColor: colors.surfaceMuted }]}
          contentFit="cover"
          transition={motion.normal}
          recyclingKey={images[0]}
          accessibilityLabel="Entry photo"
        />
      </Pressable>
    );
  }

  return (
    <ScrollTrackRow
      uris={images}
      itemWidth={photoWidth}
      edgeInset={edgeInset}
      style={style}
      renderItem={({ uri, index }) => (
        <Pressable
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
            style={[styles.thumbnail, { backgroundColor: colors.surfaceMuted }]}
            contentFit="cover"
            transition={motion.normal}
            accessibilityLabel={`Image ${index + 1} of ${images.length}`}
          />
        </Pressable>
      )}
    />
  );
}

const styles = StyleSheet.create({
  singleImageWrap: {
    width: "100%",
    borderRadius: radius.md,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
  },
  singleImage: {
    width: "100%",
    aspectRatio: 16 / 10,
    borderRadius: radius.md,
  },
  thumbnailWrap: {
    borderRadius: radius.md,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
  },
  thumbnail: {
    width: "100%",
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
