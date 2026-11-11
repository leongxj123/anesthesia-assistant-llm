/** 听诊器品牌标：避免与「新建」加号混淆 */
export default function BrandMark({
  className = 'h-8 w-8',
  iconClassName = 'h-4 w-4',
}: {
  className?: string;
  iconClassName?: string;
}) {
  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white ${className}`}
      aria-hidden
      title="麻醉科会诊助手"
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={iconClassName}
      >
        <path d="M6 3v8a6 6 0 0 0 12 0V3" />
        <path d="M6 3h2.5a1.5 1.5 0 0 1 0 3H6" />
        <path d="M18 3h-2.5a1.5 1.5 0 0 0 0 3H18" />
        <circle cx="18" cy="19" r="2" />
        <path d="M18 15a4 4 0 0 0-4-4h-1" />
      </svg>
    </div>
  );
}
