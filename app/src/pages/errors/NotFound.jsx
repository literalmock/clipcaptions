import { Link, useNavigate } from 'react-router-dom';
import ErrorScreen from './ErrorScreen';

export default function NotFound() {
  const navigate = useNavigate();
  return (
    <ErrorScreen
      code="404"
      title="This page missed its cue"
      message="The link may be old or mistyped, or the project was deleted."
      actions={(
        <>
          <Link to="/dashboard" className="ui-btn ui-btn--primary ui-btn--lg">Go to your projects</Link>
          <button type="button" className="ui-btn ui-btn--secondary ui-btn--lg" onClick={() => navigate(-1)}>Go back</button>
        </>
      )}
    />
  );
}
