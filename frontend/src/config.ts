export interface Station {
  id: string;
  name: string;
  /** The line you usually ride from here; always included in alerts. */
  mainLine: string;
  /** Minutes to drive from home to this station. */
  driveMins: number;
}

export interface Destination {
  id: string;
  name: string;
  /** Minutes from the platform to where you're headed (and back). */
  walkMins: number;
}

/** Where you can head in the city. The first is the office, and what the app always starts on. */
export const destinations: [Destination, ...Destination[]] = [
  { id: '200080', name: 'Wynyard', walkMins: 5 },
  { id: '200070', name: 'Town Hall', walkMins: 0 },
  { id: '200050', name: 'St James', walkMins: 0 },
  { id: '200060', name: 'Central', walkMins: 0 },
];

export const config = {
  stations: [
    { id: '217010', name: 'Warwick Farm', mainLine: 'T2', driveMins: 10 },
    { id: '217310', name: 'Holsworthy', mainLine: 'T8', driveMins: 22 },
  ] satisfies Station[],
  /** Spare minutes to park and reach the platform, on top of the drive. */
  parkMins: 5,
  /** Usual times, used as the starting point of "Leave at" / "Arrive by". */
  arriveBy: '09:00',
  leaveWork: '17:00',
};

export const apiKey: string = import.meta.env?.VITE_TFNSW_API_KEY ?? (globalThis as any).process?.env?.VITE_TFNSW_API_KEY ?? '';
