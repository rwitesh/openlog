import Feather from "@expo/vector-icons/Feather";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ThemedText } from "@/components/ui/ThemedText";
import type { RootStackParamList } from "@/navigation/types";
import { metrics, press, radius, space, typography, useTheme } from "@/theme";
import { useWelcomeFlow } from "./useWelcomeFlow";
import { WelcomeShowcase } from "./WelcomeShowcase";

type Props = NativeStackScreenProps<RootStackParamList, "Welcome">;

export function WelcomeScreen({ navigation }: Props) {
  const { theme } = useTheme();
  const { colors } = theme;
  const insets = useSafeAreaInsets();

  const flow = useWelcomeFlow(navigation);
  const { step, name, canContinue } = flow;

  if (step === "showcase") {
    return <WelcomeShowcase onFinish={flow.finishShowcase} />;
  }

  return (
    <View
      style={[
        styles.screen,
        {
          backgroundColor: colors.background,
          paddingTop: insets.top + space.md,
          paddingBottom: insets.bottom + space.xl,
        },
      ]}
    >
      <Pressable
        onPress={flow.goBackStep}
        style={({ pressed }) => [styles.backButton, pressed && press]}
        accessibilityRole="button"
        accessibilityLabel="Go back"
      >
        <Feather name="chevron-left" size={metrics.iconMd} color={colors.text} />
        <ThemedText style={[typography.settingLabel, { color: colors.text }]}>Back</ThemedText>
      </Pressable>

      <View style={styles.content}>
        <View style={styles.body}>
          <View style={styles.headerBlock}>
            <ThemedText
              weight="semibold"
              style={[typography.headerGreeting, { color: colors.text }]}
            >
              What should we call you?
            </ThemedText>
            <ThemedText style={[typography.headerSubtitle, { color: colors.textSecondary }]}>
              Shown on your entries.
            </ThemedText>
          </View>

          <View
            style={[
              styles.field,
              { backgroundColor: colors.surfaceMuted, borderColor: colors.separator },
            ]}
          >
            <TextInput
              value={name}
              onChangeText={flow.setName}
              placeholder="Full name"
              placeholderTextColor={colors.textTertiary}
              autoCapitalize="words"
              autoCorrect={false}
              autoFocus
              returnKeyType="done"
              maxLength={40}
              onSubmitEditing={flow.submitStep}
              style={[typography.headerSubtitle, styles.input, { color: colors.text }]}
            />
            {/* The keyboard's Done key saves too; this stays when the keyboard is closed. */}
            {canContinue ? (
              <Pressable
                onPress={flow.submitStep}
                hitSlop={space.sm}
                style={({ pressed }) => [
                  styles.saveButton,
                  { backgroundColor: colors.accent },
                  pressed && press,
                ]}
                accessibilityLabel="Save name"
                accessibilityRole="button"
              >
                <Feather name="check" size={metrics.iconMd} color="#FFFFFF" />
              </Pressable>
            ) : null}
          </View>
        </View>

        <Pressable
          onPress={flow.openRestore}
          style={({ pressed }) => [styles.linkButton, pressed && press]}
          accessibilityRole="button"
        >
          <ThemedText style={[typography.settingLabel, { color: colors.textSecondary }]}>
            Restore a backup
          </ThemedText>
        </Pressable>
      </View>
      <View style={styles.keyboardSpace} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    paddingHorizontal: space.xxl,
  },
  backButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    alignSelf: "flex-start",
    paddingVertical: space.sm,
    paddingRight: space.lg,
  },
  content: {
    flexGrow: 1,
    justifyContent: "center",
    gap: space.xl,
  },
  // Kept free for the keyboard, so the content doesn't move when it opens. Shrinks on short screens.
  keyboardSpace: {
    flexBasis: "45%",
    flexShrink: 1,
  },
  body: {
    gap: space.lg,
  },
  headerBlock: {
    gap: space.xs,
  },
  linkButton: {
    alignItems: "center",
    paddingVertical: space.sm,
  },
  field: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingRight: space.sm,
  },
  input: {
    flex: 1,
    paddingHorizontal: space.lg,
    paddingVertical: space.md + 2,
  },
  saveButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
});
