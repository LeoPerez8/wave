import { useArtistPhoto } from "@/library/artistPhotos";
import { useArtistPhotosEnabled } from "@/settings/artistPhotos";
import { usePlayedArtist } from "@/stats/PlayedEntityViews";
import { ArtistImage } from "./ArtistImage";

/** An artist named by a mix or a show may not have a single local song. */
export function OnlinePortrait({
  name,
  size,
  square = false,
}: {
  name: string;
  size: number;
  square?: boolean;
}) {
  const enabled = useArtistPhotosEnabled();
  const local = useArtistPhoto(name);
  const { image } = usePlayedArtist(
    { id: name, name, online: true, thumbPath: null, artworkPath: null },
    enabled && !local,
  );
  return (
    <ArtistImage
      artist={{
        name,
        thumbPath: null,
        artworkPath: null,
        imageUrl: enabled && "imageUrl" in image ? image.imageUrl : null,
      }}
      large
      square={square}
      size={size}
    />
  );
}
