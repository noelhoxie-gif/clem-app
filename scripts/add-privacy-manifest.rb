# Adds PrivacyInfo.xcprivacy to the App target (resources build phase). Idempotent.
# Run with the CocoaPods gem path, see scripts/ios-native-setup.sh.
require "xcodeproj"
proj_path = ARGV[0] or abort("usage: add-privacy-manifest.rb <App.xcodeproj>")
project = Xcodeproj::Project.open(proj_path)
target = project.targets.find { |t| t.name == "App" } or abort("App target not found")
group = project.main_group["App"] or abort("App group not found")
if group.files.any? { |f| f.path == "PrivacyInfo.xcprivacy" }
  puts "already present"
else
  ref = group.new_file("PrivacyInfo.xcprivacy")
  target.resources_build_phase.add_file_reference(ref)
  project.save
  puts "added"
end
