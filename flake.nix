{
  description = "Scramjet local route proxy";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    bun2nix.url = "github:nix-community/bun2nix/2.1.2";
    bun2nix.inputs.nixpkgs.follows = "nixpkgs";
  };

  outputs =
    {
      self,
      nixpkgs,
      bun2nix,
    }:
    let
      eachSystem = nixpkgs.lib.genAttrs (builtins.attrNames bun2nix.packages);
    in
    {
      packages = eachSystem (
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          builder = bun2nix.packages.${system}.default;
        in
        {
          nestail = builder.mkDerivation {
            packageJson = ./package.json;
            src = self;
            bunDeps = builder.fetchBunDeps { bunNix = ./bun.nix; };
            bunInstallFlags = [
              "--production"
              "--frozen-lockfile"
              "--linker=isolated"
            ];
            dontRunLifecycleScripts = true;
            dontUseBunBuild = true;
            nativeBuildInputs = [ pkgs.makeWrapper ];

            installPhase = ''
              runHook preInstall
              mkdir -p "$out/share/nestail"
              cp -R package.json src node_modules "$out/share/nestail/"
              makeWrapper ${pkgs.bun}/bin/bun "$out/bin/nestail" \
                --add-flags "--no-install $out/share/nestail/src/cli.ts"
              runHook postInstall
            '';
          };
          default = self.packages.${system}.nestail;
        }
      );

      apps = eachSystem (system: {
        default = {
          type = "app";
          program = "${self.packages.${system}.nestail}/bin/nestail";
        };
      });

      devShells = eachSystem (system: {
        default = nixpkgs.legacyPackages.${system}.mkShell {
          packages = [
            nixpkgs.legacyPackages.${system}.bun
            bun2nix.packages.${system}.default
          ];
        };
      });
    };
}
