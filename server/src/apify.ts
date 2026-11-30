import { ApifyClient } from 'apify-client';
// apify-client loads proxy-agent via a dynamic require that Vercel's file tracing can't see.
import 'proxy-agent';
import dotenv from "dotenv";

dotenv.config();

const apifyClient = new ApifyClient({
  token: `${process.env.APIFY_TOKEN}`,
});

export { apifyClient };