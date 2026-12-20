import { useState } from "react";
import { useAuth } from "../context/AuthContext";
import { uploadFileRequest } from "../api/upload.api";
import { AVATAR_ATTEMPTS, compressImage } from "../lib/image-compress";

// የ Channel/Group avatar ፎቶ ይጨምቃል እና ይሰቅላል። የ DB URL ይመልሳል፤ ካልተሳካ null (ምክንያቱ errorText ውስጥ)
export function useAvatarUpload() {
  const { accessToken } = useAuth();
  const [isUploading, setIsUploading] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const upload = async (file: File): Promise<string | null> => {
    setErrorText(null);
    if (!file.type.startsWith("image/") || file.type === "image/svg+xml") {
      setErrorText("Please select a PNG, JPEG, or WebP image.");
      return null;
    }
    if (!accessToken) {
      setErrorText("Please sign in again.");
      return null;
    }
    setIsUploading(true);
    try {
      const blob = await compressImage(file, AVATAR_ATTEMPTS);
      const result = await uploadFileRequest(
        accessToken,
        blob,
        "avatar",
        "avatar.jpg",
      );
      return result.url;
    } catch (err) {
      setErrorText(
        err instanceof Error ? err.message : "Couldn't upload the photo.",
      );
      return null;
    } finally {
      setIsUploading(false);
    }
  };

  return { upload, isUploading, errorText };
}
