import { useCallback, useMemo } from "react";
import { Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import InfoIcon from "lucide-react-native/icons/info";
import Smartphone from "lucide-react-native/icons/smartphone";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useDaemonConfig } from "@/hooks/use-daemon-config";
import { useHostFeatureMap } from "@/runtime/host-features";
import { useHosts } from "@/runtime/host-runtime";
import { density } from "@/styles/density";
import type { Theme } from "@/styles/theme";

// The Usage summary's icon size and line box, so the two footer rows read as one block.
const ICON_SIZE = 14;
const LINE_HEIGHT = 16;

const ThemedSmartphone = withUnistyles(Smartphone);
const ThemedInfo = withUnistyles(InfoIcon);
const mutedColor = (theme: Theme) => ({ color: theme.colors.foregroundMuted });

/** AFK is held by each daemon, so every connected host that knows it gets its own row. */
export function SidebarAfkToggle() {
  const hosts = useHosts();
  const serverIds = useMemo(() => hosts.map((host) => host.serverId), [hosts]);
  // COMPAT(afkMode): added in v0.22.4, remove gate after 2027-07-01.
  const supported = useHostFeatureMap(serverIds, "afkMode");
  const shown = hosts.filter((host) => supported.get(host.serverId));

  return shown.map((host) => (
    <AfkRow
      key={host.serverId}
      serverId={host.serverId}
      hostLabel={shown.length > 1 ? host.label : null}
    />
  ));
}

function AfkRow({ serverId, hostLabel }: { serverId: string; hostLabel: string | null }) {
  const { t } = useTranslation();
  const { config, patchConfig } = useDaemonConfig(serverId);
  const handleChange = useCallback(
    (next: boolean) => {
      void patchConfig({ afk: next }).catch((error) => {
        console.warn("[SidebarAfkToggle] Failed to change AFK mode", error);
      });
    },
    [patchConfig],
  );
  const title = hostLabel ? `${t("sidebar.afk.label")} · ${hostLabel}` : t("sidebar.afk.label");
  const info = t("sidebar.afk.info");

  return (
    <View style={styles.container}>
      <View style={styles.row} testID="sidebar-afk">
        <ThemedSmartphone size={ICON_SIZE} uniProps={mutedColor} />
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        <Tooltip delayDuration={300} enabledOnMobile>
          <TooltipTrigger asChild>
            <View
              accessible
              accessibilityRole="image"
              accessibilityLabel={info}
              testID="sidebar-afk-info"
            >
              <ThemedInfo size={ICON_SIZE} uniProps={mutedColor} />
            </View>
          </TooltipTrigger>
          <TooltipContent side="top" align="start" offset={8} testID="sidebar-afk-info-tooltip">
            <Text style={styles.tooltipText}>{info}</Text>
          </TooltipContent>
        </Tooltip>
        <View style={styles.spacer} />
        <Switch
          value={config ? config.afk === true : null}
          onValueChange={handleChange}
          accessibilityLabel={title}
          testID="sidebar-afk-switch"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  // The footer rows' inset, then the Usage row's own, so the icons share one rail.
  container: {
    paddingHorizontal: theme.spacing[2],
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1.5],
    minHeight: density.tightRowHeight,
    paddingVertical: theme.spacing[1],
    paddingHorizontal: theme.spacing[2],
  },
  title: {
    flexShrink: 1,
    // Muted like the usage line's labels ("5h", "wk"); its bright colour is for the numbers.
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    lineHeight: LINE_HEIGHT,
    fontVariant: ["tabular-nums"],
  },
  spacer: {
    flex: 1,
  },
  tooltipText: {
    maxWidth: 240,
    color: theme.colors.popoverForeground,
    fontSize: theme.fontSize.sm,
    lineHeight: LINE_HEIGHT,
  },
}));
