import { appDeps } from '../../../../../../server/container';
import { handleTripVisibility } from '../../../../../../server/handlers/travel';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  return handleTripVisibility(request, appDeps(), id);
}
