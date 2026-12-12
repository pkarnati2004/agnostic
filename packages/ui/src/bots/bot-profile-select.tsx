import type { Profile } from "@agnostic/core";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
} from "../components/select";
import { ProfileChip } from "../profile/profile-chip";

// The value the daemon resolves through the recommender at each run.
const RECOMMENDED = "recommended";

type BotProfileSelectProps = {
  id: string;
  profiles: Profile[];
  /** What the file says: `recommended`, a profile id, or anything else the user wrote. */
  value: string;
  onChange: (value: string) => void;
};

/**
 * Recommended first, then every profile this machine can run. A value that is neither, such as a
 * harness id, is offered as written, so a save writes it back unchanged.
 */
export function BotProfileSelect({ id, profiles, value, onChange }: BotProfileSelectProps) {
  const available = profiles.filter((profile) => profile.available);
  const listed = value === RECOMMENDED || available.some((profile) => profile.id === value);
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id} aria-label="Profile" mono>
        <span>{listed ? <Choice value={value} /> : `as written: ${value}`}</span>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={RECOMMENDED}>Recommended</SelectItem>
        {!listed && <SelectItem value={value}>as written: {value}</SelectItem>}
        {available.length > 0 && <SelectSeparator />}
        {available.map((profile) => (
          <SelectItem key={profile.id} value={profile.id}>
            <ProfileChip profileId={profile.id} variant="option" />
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function Choice({ value }: { value: string }) {
  return value === RECOMMENDED ? "Recommended" : <ProfileChip profileId={value} variant="option" />;
}
