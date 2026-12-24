export interface Station {
  id: string;
  name: string;
  /** The line you usually ride from here; always included in alerts. */
  mainLine: string;
  /** Minutes to drive from home to this station. */
  driveMins: number;
}

export const config = {
  office: { id: '200080', name: 'Wynyard' },
  stations: [
    { id: '217010', name: 'Warwick Farm', mainLine: 'T2', driveMins: 10 },
    { id: '217310', name: 'Holsworthy', mainLine: 'T8', driveMins: 22 },
  ] satisfies Station[],
  /** Spare minutes to park and reach the platform, on top of the drive. */
  parkMins: 5,
  /** Wynyard platform to your desk (and back). */
  walkMins: 5,
  /** Usual times, used as the starting point of "Leave at" / "Arrive by". */
  arriveBy: '09:00',
  leaveWork: '17:00',
};

export const apiKey: string = import.meta.env?.VITE_TFNSW_API_KEY ?? (globalThis as any).process?.env?.VITE_TFNSW_API_KEY ?? '';
