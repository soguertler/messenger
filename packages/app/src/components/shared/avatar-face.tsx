import { useState } from "react";
import { AvatarFallback } from "@messenger/shadcn/ui";

export function AvatarFace({
  src,
  initial,
  fallbackClass,
}: {
  src: string | undefined;
  initial: string | undefined;
  fallbackClass: string;
}) {
  const [loaded, setLoaded] = useState(false);
  return (
    <>
      {!loaded && <AvatarFallback className={fallbackClass}>{initial}</AvatarFallback>}
      {src && (
        <img
          data-slot="avatar-image"
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          className={`absolute inset-0 size-full rounded-full object-cover ${loaded ? "" : "invisible"}`}
          onLoad={() => setLoaded(true)}
          onError={() => setLoaded(false)}
        />
      )}
    </>
  );
}
