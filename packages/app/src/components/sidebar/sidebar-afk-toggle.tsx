import { useCallback, useMemo } from "react";
import { Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { StyleSheet } from "react-native-unistyles";
import { Switch } from "@/components/ui/switch";
import { useDaemonConfig } from "@/hooks/use-daemon-config";
import { useHostFeatureMap } from "@/runtime/host-features";
import { useHosts } from "@/runtime/host-runtime";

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
  const afk = config ? config.afk === true : null;
  const handleChange = useCallback(
    (next: boolean) => {
      void patchConfig({ afk: next }).catch((error) => {
        console.warn("[SidebarAfkToggle] Failed to change AFK mode", error);
      });
    },
    [patchConfig],
  );
  const title = hostLabel ? `${t("sidebar.afk.label")} · ${hostLabel}` : t("sidebar.afk.label");

  return (
    <View style={styles.row} testID="sidebar-afk">
      <View style={styles.text}>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        <Text style={afk ? styles.stateOn : styles.state} numberOfLines={1}>
          {afk ? t("sidebar.afk.on") : t("sidebar.afk.off")}
        </Text>
      </View>
      <Switch
        value={afk}
        onValueChange={handleChange}
        accessibilityLabel={title}
        testID="sidebar-afk-switch"
      />
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    paddingHorizontal: theme.spacing[4],
    paddingVertical: theme.spacing[1.5],
  },
  text: {
    flex: 1,
  },
  title: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
  },
  state: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  stateOn: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
  },
}));
