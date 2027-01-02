export const createPortfolioController = ({ portfolioService }) => ({
  overview: async (req, res) => res.json(await portfolioService.overview(req.user)),
});
