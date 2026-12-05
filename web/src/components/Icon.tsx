/** Small line icons (16 px grid), drawn with the text colour. Decorative: the label next to them carries the meaning. */
const PATHS = {
  workspace: 'M2.5 13.5v-9h5v9M7.5 7.5h6v6M2 13.5h12M4.5 6.5h1M4.5 9h1M4.5 11.5h1M10 10h1M10 12h1',
  folder: 'M2 4.5h4l1.5 1.5H14v7H2z',
  person: 'M8 8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM3 13.5c.6-2.3 2.5-3.5 5-3.5s4.4 1.2 5 3.5',
  people: 'M6 8a2.2 2.2 0 1 0 0-4.400 2.2 2.2 0 0 0 0 4.400zM1.800 13c.5-2 2-3 4.200-3s3.700 1 4.200 3M10.500 3.800a2.200 2.200 0 0 1 0 4.200M12 10.200c1.200.4 2 1.300 2.300 2.800',
  globe: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM2 8h12M8 2c-2 2-2 10 0 12M8 2c2 2 2 10 0 12',
  trash: 'M3 4.500h10M6.500 4.500v-2h3v2M4.500 4.500l.600 9h5.800l.600-9M6.800 7v4M9.200 7v4',
  all: 'M2.500 3.500h11v3h-11zM2.500 9.500h11v3h-11z',
  plus: 'M8 3v10M3 8h10',
  dots: 'M3.500 8h.010M8 8h.010M12.500 8h.010',
  upload: 'M8 11V3M4.500 6.500 8 3l3.500 3.500M3 13h10',
  link: 'M6.500 9.500l3-3M7 5l1.200-1.200a2.500 2.500 0 0 1 3.500 3.500L10.500 8.500M9 11l-1.200 1.200a2.500 2.500 0 0 1-3.500-3.500L5.500 7.500',
  edit: 'M3 13l.600-2.800 7-7 2.200 2.200-7 7zM9.500 4.300l2.200 2.200',
  eye: 'M1.500 8c1.800-3 4-4.500 6.500-4.500S12.700 5 14.500 8c-1.800 3-4 4.500-6.500 4.500S3.300 11 1.500 8zM8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  move: 'M2.500 8h10M9 4.500 12.500 8 9 11.500',
  pause: 'M5.500 3.500v9M10.500 3.500v9',
  play: 'M5 3.500v9l7-4.500z',
  chart: 'M2.500 13.500h11M4.500 13v-4M8 13V4M11.500 13V7',
  html: 'M3 2.500h10v11H3zM3 5.500h10M6 8.500l-1.500 1.500L6 11.500M10 8.500l1.500 1.500L10 11.500',
  pdf: 'M4 2h5.500L12.500 5v9H4zM9.500 2v3h3M6 8.500h4.500M6 11h4.500',
  image: 'M2.500 3h11v10h-11zM2.500 11l3.500-3.500 2.500 2.500 2-2 3 3M10.500 6.200h.010',
  none: 'M4 2h5.500L12.500 5v9H4zM9.500 2v3h3',
  menu: 'M2.500 4.500h11M2.500 8h11M2.500 11.500h11',
  chevron: 'M6 3.500 10.500 8 6 12.500',
  close: 'M3.500 3.500l9 9M12.500 3.500l-9 9',
  expand: 'M9.500 2.500h4v4M13.500 2.500 9 7M6.500 13.500h-4v-4M2.500 13.500 7 9',
  copy: 'M5.500 5.500h8v8h-8zM2.500 10.500v-8h8',
  restore: 'M3 8a5 5 0 1 0 1.700-3.700M3 2.500v3h3',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}
