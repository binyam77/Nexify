import { useEffect, useId, useRef, useState } from "react";
import { Camera } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useKeyboardInset } from "../hooks/useKeyboardInset";
import { ApiError } from "../lib/api-client";
import {
  checkFileBeforeUpload,
  uploadAvatarImage,
  uploadErrorMessage,
} from "../lib/upload-checks";

// TODO: ከ profile.tsx ጋር ተመሳሳይ ነው፤ ወደ አንድ የጋራ ፋይል (lib/username.ts) ይዛወራል
const USERNAME_RE = /^[a-z0-9_]{3,30}$/;

interface EditProfileFormProps {
  showUsername?: boolean;
  onSaved?: () => void;
  // Save አሞሌ ከታች ሲጣበቅ ጀርባው ከ host ገጽ ቀለም ጋር መመሳሰል አለበት
  footerClassName?: string;
}

export default function EditProfileForm({
  showUsername = true,
  onSaved,
  footerClassName = "bg-surface",
}: EditProfileFormProps) {
  const { user, updateProfile } = useAuth();
  const [name, setName] = useState(user?.name || user?.username || "");
  const [username, setUsername] = useState(user?.username ?? "");
  const [bio, setBio] = useState(user?.bio ?? "");
  const [isSaving, setIsSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [photoNotice, setPhotoNotice] = useState<string | null>(null);
  // የተመረጠ አዲስ ፎቶ (ገና አልተሰቀለም፤ Save ሲጫን ይሰቀላል)
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState("");
  const avatarInputRef = useRef<HTMLInputElement>(null);
  // ተሰቅሎ updateProfile ከወደቀ እንደገና እንዳይሰቀል
  const uploadedAvatarRef = useRef<{ file: File; url: string } | null>(null);

  // የ preview blob URL ሲቀየር ወይም ሲዘጋ ማስለቀቅ
  useEffect(() => {
    return () => {
      if (avatarPreview) URL.revokeObjectURL(avatarPreview);
    };
  }, [avatarPreview]);

  const { inset } = useKeyboardInset();

  // ስም በቅርቡ ከተቀየረ መስኩ ይዘጋል (ከ server ጋር ተመሳሳይ ህግ፣ server ወሳኙ ነው)
  const usernameLockedUntil = user?.usernameNextChangeAt
    ? new Date(user.usernameNextChangeAt)
    : null;
  const usernameLocked =
    usernameLockedUntil !== null && usernameLockedUntil > new Date();
  const displayNameLockedUntil = user?.displayNameNextChangeAt
    ? new Date(user.displayNameNextChangeAt)
    : null;
  const displayNameLocked =
    displayNameLockedUntil !== null && displayNameLockedUntil > new Date();
  const rootRef = useRef<HTMLDivElement>(null);
  const id = useId();

  // Keyboard ከተከፈተ በኋላ ትኩረት ያለው input ከ keyboard በላይ እንዲታይ
  useEffect(() => {
    if (inset === 0) return;
    const active = document.activeElement;
    if (active instanceof HTMLElement && rootRef.current?.contains(active)) {
      active.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }, [inset]);

  // Keyboard ክፍት ሆኖ ወደ ሌላ input ሲዘዋወሩ
  const handleFocus = (e: React.FocusEvent<HTMLDivElement>) => {
    if (inset > 0) {
      e.target.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  };

  const handlePhotoClick = () => avatarInputRef.current?.click();

  const handleAvatarPicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // ተመሳሳይ ፋይል እንደገና መምረጥ እንዲቻል
    if (!file) return;
    const problem = checkFileBeforeUpload(file, "avatar");
    if (problem) {
      setPhotoNotice(problem);
      setTimeout(() => setPhotoNotice(null), 4000);
      return;
    }
    uploadedAvatarRef.current = null;
    setPhotoNotice(null);
    setAvatarFile(file);
    setAvatarPreview(URL.createObjectURL(file));
  };

  const handleSave = async () => {
    setSaved(false);
    if (!name.trim()) {
      setSaveError("Display name can't be empty.");
      return;
    }
    const nextUsername = username.trim().toLowerCase();
    if (showUsername && !USERNAME_RE.test(nextUsername)) {
      setSaveError("Username: 3–30 characters, only a–z, 0–9 and _.");
      return;
    }

    setIsSaving(true);
    setSaveError(null);
    // ስህተቱ ከሰቀላ ወይስ ከማስቀመጥ እንደመጣ ለመለየት
    let stage: "upload" | "save" = "save";
    try {
      // አዲስ ፎቶ ከተመረጠ መጀመሪያ ይሰቀላል (ቀድሞ ተሰቅሎ ከሆነ እንደገና አይሰቀልም)
      let avatarUrl: string | undefined;
      if (avatarFile) {
        const cached = uploadedAvatarRef.current;
        if (cached && cached.file === avatarFile) {
          avatarUrl = cached.url;
        } else {
          stage = "upload";
          const url = await uploadAvatarImage(avatarFile);
          uploadedAvatarRef.current = { file: avatarFile, url };
          avatarUrl = url;
          stage = "save";
        }
      }

      await updateProfile({
        // የሚታየው ስም ካልተቀየረ አይላክም (የ 7 ቀን ገደብ እንዳይጀምር)
        ...(name.trim() !== (user?.name || user?.username || "") && {
          displayName: name.trim(),
        }),
        // username የተቀየረ ከሆነ ብቻ ይላካል
        ...(showUsername &&
          nextUsername !== user?.username && { username: nextUsername }),
        bio: bio.trim(),
        // ወደ backend የሚሄደው ከ upload የተመለሰው ዘመድ url ብቻ (user.photo በጭራሽ አይደለም)
        ...(avatarUrl && { avatar: avatarUrl }),
      });
      setAvatarFile(null);
      setAvatarPreview("");
      uploadedAvatarRef.current = null;
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
      onSaved?.();
    } catch (e) {
      console.error("Failed to save profile:", e);
      setSaveError(
        stage === "upload"
          ? uploadErrorMessage(e)
          : e instanceof ApiError && e.statusCode === 403
            ? e.message
            : e instanceof ApiError && e.statusCode === 409
              ? "That username is already taken."
              : "Couldn't save. Check your connection and try again.",
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      ref={rootRef}
      onFocus={handleFocus}
      // Keyboard ሲከፈት ከታች ቦታ ይጨመራል፣ ስለዚህ የታችኛው input ከ keyboard በላይ መሸብለል ይችላል
      style={{ paddingBottom: inset }}
      className="flex flex-col gap-5"
    >
      {/* Avatar */}
      <div className="flex flex-col items-center">
        <button
          type="button"
          onClick={handlePhotoClick}
          aria-label="Change photo"
          className="relative w-28 h-28"
        >
          <div className="w-full h-full rounded-full overflow-hidden bg-surface-secondary flex items-center justify-center">
            {avatarPreview || user?.photo ? (
              <img
                src={avatarPreview || user?.photo}
                alt="Avatar"
                className="w-full h-full object-cover"
              />
            ) : (
              <Camera className="w-8 h-8 text-icon-muted" />
            )}
          </div>
          <div className="absolute bottom-0 right-0 w-9 h-9 rounded-full bg-surface shadow-md border border-border-subtle flex items-center justify-center">
            <Camera className="w-4 h-4 text-icon-primary" />
          </div>
        </button>
        <input
          ref={avatarInputRef}
          type="file"
          accept="image/*"
          onChange={handleAvatarPicked}
          className="hidden"
        />
        {photoNotice && (
          <p className="mt-2 text-xs font-semibold text-warning text-center">
            {photoNotice}
          </p>
        )}
      </div>

      {/* Fields */}
      <div>
        <label
          htmlFor={`${id}-name`}
          className="block text-sm text-text-secondary mb-1.5"
        >
          Display Name
        </label>
        <input
          id={`${id}-name`}
          type="text"
          value={name}
          disabled={displayNameLocked}
          onChange={(e) => setName(e.target.value.slice(0, 20))}
          className="w-full px-4 py-3 bg-input-bg border border-input-border focus:border-input-focus outline-none rounded-xl text-base text-input-text disabled:opacity-60"
        />
        {displayNameLocked && displayNameLockedUntil && (
          <p className="mt-1 text-xs text-text-muted">
            You can change your display name again on{" "}
            {displayNameLockedUntil.toLocaleDateString()}.
          </p>
        )}
      </div>

      {showUsername && (
        <div>
          <label
            htmlFor={`${id}-username`}
            className="block text-sm text-text-secondary mb-1.5"
          >
            Username
          </label>
          <div className="relative">
            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-base text-text-muted select-none">
              @
            </span>
            <input
              id={`${id}-username`}
              type="text"
              value={username}
              disabled={usernameLocked}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              onChange={(e) =>
                setUsername(e.target.value.toLowerCase().slice(0, 30))
              }
              className="w-full pl-9 pr-4 py-3 bg-input-bg border border-input-border focus:border-input-focus outline-none rounded-xl text-base text-input-text disabled:opacity-60"
            />
          </div>
          {usernameLocked && usernameLockedUntil && (
            <p className="mt-1 text-xs text-text-muted">
              You can change your username again on{" "}
              {usernameLockedUntil.toLocaleDateString()}.
            </p>
          )}
        </div>
      )}

      <div>
        <label
          htmlFor={`${id}-bio`}
          className="block text-sm text-text-secondary mb-1.5"
        >
          Bio
        </label>
        <textarea
          id={`${id}-bio`}
          value={bio}
          onChange={(e) => setBio(e.target.value.slice(0, 150))}
          rows={3}
          className="w-full px-4 py-3 bg-input-bg border border-input-border focus:border-input-focus outline-none rounded-xl text-base text-input-text resize-none"
        />
        <p className="mt-1 text-right text-xs text-text-muted">
          {bio.length}/150
        </p>
      </div>

      {saveError && (
        <p
          role="alert"
          className="text-sm font-semibold text-error bg-error-light border border-error-border rounded-xl px-4 py-2.5"
        >
          {saveError}
        </p>
      )}
      {saved && <p className="text-sm font-semibold text-success">Saved</p>}

      <div
        style={{
          bottom: inset,
          // Keyboard ሲከፈት የ safe-area ቦታ አያስፈልግም
          paddingBottom: inset > 0 ? "0.75rem" : undefined,
        }}
        className={`sticky z-10 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] ${footerClassName}`}
      >
        <button
          onClick={handleSave}
          disabled={isSaving}
          className="w-full py-3.5 rounded-xl bg-primary hover:opacity-90 text-text-on-primary text-base font-bold transition-opacity disabled:opacity-50"
        >
          {isSaving ? "Saving..." : "Save"}
        </button>
      </div>
    </div>
  );
}
