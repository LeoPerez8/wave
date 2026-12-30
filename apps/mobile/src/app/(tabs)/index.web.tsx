import { View } from "react-native";
import { grid } from "@/catalog/grid";
import { ShowShelf } from "@/home/UpcomingShows";
import { useLocalisation } from "@/localisation/localisation";
import type { FollowedArtist, FollowShow } from "@wave/core";

const artist: FollowedArtist = {
  name: "Jack Johnson",
  key: "jack johnson",
  level: "shows",
  followedAt: 1,
  deezerId: null,
  ytBrowseId: null,
};
const shows: FollowShow[] = [
  ["16", "Rio de Janeiro", "Qualistage"],
  ["18", "Florianópolis", "Stage Music Park"],
  ["20", "São Paulo", "Nubank Parque"],
].map(([day, city, venue]) => ({
  id: day!,
  artistKey: artist.key,
  startsAt: `2027-02-${day}T23:59:59`,
  city: city!,
  venue: venue!,
  country: "BR",
  ticketUrl:
    day === "20"
      ? "https://www.eventim.com.br/artist/jackjohnson/"
      : "https://www.livepass.com.br/artist/jack-johnson/",
}));
export default function TicketStudy() {
  const { strings } = useLocalisation();
  return (
    <View
      className="flex-1 bg-background"
      style={{ paddingHorizontal: grid.margin, paddingTop: 36 }}
    >
      <ShowShelf
        title={strings.upcomingShows.title}
        cards={shows}
        follows={[artist]}
        imageUrl="https://cdn-images.dzcdn.net/images/artist/a2ca70ff88cb2ddb90b6860ba038f16f/1000x1000-000000-80-0-0.jpg"
      />
    </View>
  );
}
