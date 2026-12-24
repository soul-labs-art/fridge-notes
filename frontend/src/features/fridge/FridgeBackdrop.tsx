/** The photographed fridge and its cut-out, shared by the live door and its cards. */
export function FridgeBackdrop() {
  return (
    <>
      <div className="floor" aria-hidden="true" />
      <div className="fridge" aria-hidden="true">
        <div className="fridge__body">
          <div className="fridge__cut">
            <div className="fridge__top"><i /></div>
            <div className="fridge__bottom"><i /></div>
            <i className="fridge__handle" />
          </div>
        </div>
        <svg className="fridge__kick" viewBox="0 0 860 120" preserveAspectRatio="none">
          <path d="M64 4L796 4L800 48L794 54L70 54L62 48z" fill="#2c3036" stroke="#101215" strokeWidth="2" />
          <path d="M66 5L794 5" stroke="#9aa1ab" strokeWidth="3" />
          <path d="M300 22h260M300 34h260" stroke="#4a5059" strokeWidth="3" strokeLinecap="round" />
        </svg>
        <i className="fridge__seam" />
      </div>
    </>
  )
}
