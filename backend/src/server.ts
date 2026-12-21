// Order matters: telemetry reads the environment, and must load before express.
import 'dotenv/config';
import './telemetry';
import app from './app';

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`[LeeTKOB Backend] Server listening on port ${PORT}`);
});
