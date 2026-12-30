import { fullRadius, ICON, type FollowedArtist, type FollowShow } from "@wave/core";
import IconEyeOff from "@tabler/icons-react-native/IconEyeOff";
import { useEffect } from "react";
import { previewCustomInk } from "@/settings/theme";
import { useWindowDimensions, View } from "react-native";
import { useSharedValue } from "react-native-reanimated";
import { grid } from "@/catalog/grid";
import { TitledSection } from "@/catalog/TitledSection";
import { IconButton } from "@/components/IconButton";
import { ShowStack } from "@/home/ShowStack";
import { ShowCard, type NewMark } from "@/home/UpcomingShows";
import { useLocalisation } from "@/localisation/localisation";
import { useThemeColor } from "@/theme/useThemeColor";

const artist: FollowedArtist = {
  name: "Jack Johnson",
  key: "jack johnson",
  level: "shows",
  followedAt: 1,
  deezerId: null,
  ytBrowseId: null,
};
const shows: FollowShow[] = [
  // Unseen first, even when its date is later. The seen ones follow by date.
  ["20", "São Paulo", "Nubank Parque"],
  ["16", "Rio de Janeiro", "Qualistage"],
  ["18", "Florianópolis", "Stage Music Park"],
].map(([day, city, venue]) => ({
  id: day!,
  artistKey: artist.key,
  startsAt: `2027-02-${day}T23:59:59`,
  city: city!,
  venue: venue!,
  country: "BR",
  ticketUrl: "https://www.livepass.com.br/artist/jack-johnson/",
}));
const PHOTO = "/canvas/data/jj.jpg";

/** Study: three places for the "New" mark, with sample shows. */
function Study({ mark }: { mark: NewMark }) {
  const { strings } = useLocalisation();
  const heightDelta = useSharedValue(0);
  const { width: screen, fontScale } = useWindowDimensions();
  const width = screen - grid.margin * 2;
  const ink = useThemeColor("on-recap");
  return (
    <View testID={mark} style={{ paddingVertical: 12, paddingHorizontal: grid.margin }}>
      <TitledSection title={strings.upcomingShows.title}>
        <ShowStack heightDelta={heightDelta} width={width} size={shows.length}>
          {(index, next, front) => (
            <>
              <ShowCard
                mark={index === 0 ? mark : undefined}
                imageUrl={PHOTO}
                next={next}
                fontScale={fontScale}
                remaining={shows.length - 1}
                show={shows[index]!}
                artist={artist}
                cardWidth={width}
                stubWidth={Math.round((width * 150) / 460)}
              />
              {front && (
                <IconButton
                  accessibilityLabel={strings.upcomingShows.hide}
                  icon={IconEyeOff}
                  ink={ink}
                  iconSize={ICON.small.size}
                  strokeWidth={ICON.small.stroke}
                  size={36}
                  style={{ borderRadius: fullRadius(36) }}
                  className="absolute left-3 top-3 border border-white/20 bg-black/65"
                  onPress={() => {}}
                />
              )}
            </>
          )}
        </ShowStack>
      </TitledSection>
    </View>
  );
}

export default function NewTicketStudy() {
  useEffect(() => {
    const ink = globalThis.location.hash.slice(1);
    if (ink) previewCustomInk("primary").pick("#" + ink);
  }, []);
  return (
    <View className="flex-1 bg-background" style={{ paddingTop: 24 }}>
      <Study mark="stamp" />
    </View>
  );
}
